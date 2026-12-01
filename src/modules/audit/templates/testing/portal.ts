/**
 * A stand-in for the three template writes and the one template read the core's stand-in does not answer (task C-APP-AUD-04). Tests only.
 *
 *   const { app, portal } = await openScreen(<TemplateBuilderScreen id="7" />, { caps: MANAGER_CAPS });
 *   templates = installTemplates(portal, [detailTemplate(7), ...]);
 *
 * It does what the website's dispatcher does (AuditController: getTemplate lines 673-700, saveTemplate 702-796, publishTemplate 798-805,
 * deleteTemplate 807-813): a save rewrites the whole template from the payload, gives a new row to every section and question without an id
 * of this template, deletes the rest and adds 1 to the version; nothing is ever removed, only archived. A template name that is missing is
 * the server's own 500. Everything and everybody in it is made up.
 */
import { apiError, notFound, ok, type FakeRequest } from '@/testing';
import { rawTemplate, TEST_META, type Row } from '../../core/testing/fixtures';
import type { AuditPortal } from '../../core/testing/portal';

export { TEST_META, rawTemplate };

function number(value: unknown): number | null {
  const parsed = typeof value === 'string' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
}

const list = (value: unknown): Row[] => (Array.isArray(value) ? (value.filter((row) => typeof row === 'object' && row !== null) as Row[]) : []);
const NOW = '2026-11-25 09:00:00';

export interface TemplatesStandIn {
  /** The templates with their sections and questions: the same rows as the stand-in list answers. */
  templates: Row[];
  next: { template: number; section: number; question: number };
  /** Every save, publish and delete the stand-in applied, in order: the action and its body. */
  log: Row[];
}

/** A template as `get_template` answers it: the list row and `sections` with `questions`. */
export function detailTemplate(id: number, over: Row = {}, sections: Row[] = []): Row {
  return rawTemplate(id, { sections, ...over });
}

/** A section row with its question rows. */
export function section(id: number, name: string, questions: Row[], over: Row = {}): Row {
  return { id, template_id: null, name, sort_order: 0, repeat_enabled: 0, created_at: '2026-11-01 08:00:00', questions, ...over };
}

/** A question row. `options` is the `options_json` column, already decoded. */
export function question(id: number, type: string, label: string, over: Row = {}): Row {
  return { id, section_id: null, type, label, required: 0, scoring_weight: '1.00', auto_fail: 0, logic_json: null, options_json: null, sort_order: 0, created_at: '2026-11-01 08:00:00', ...over };
}

export const YES_NO_NA = { options: ['Yes', 'No', 'N/A'], scoring_enabled: true, scores: { Yes: 1, No: 0, 'N/A': 1 }, colors: { Yes: '#04BFAE', No: '#E53935', 'N/A': '#888' }, flagged: { No: true } };

/** A small template with three sections: the usual shape of a template in these tests. */
export function poolTemplate(id = 7, over: Row = {}, sections: Row[] = []): Row {
  const own = sections.length > 0
    ? sections
    : [
        section(11, 'Before opening', [
          question(101, 'yes_no_na', 'Is the gate closed?', { required: 1, auto_fail: 1, options_json: YES_NO_NA }),
          question(102, 'checkbox', 'Which rings are out?', { options_json: { options: ['Red', 'Yellow'], scoring_enabled: true, scores: { Red: 1, Yellow: 0 }, colors: { Red: '#04BFAE', Yellow: '#E53935' }, flagged: { Yellow: true } } }),
        ]),
        section(12, 'During the day', [question(103, 'slider', 'How busy is the pool?', { options_json: { min: 0, max: 10, step: 1 } })]),
        section(13, 'Closing', [question(104, 'text', 'Who took the keys over?', {})]),
      ];
  return detailTemplate(id, { name: 'Pool safety check', description: 'Walk the whole pool before the first guest.', category: 'Operations', is_published: 1, version: 3, section_count: own.length, question_count: own.reduce((total, entry) => total + list(entry.questions).length, 0), ...over }, own);
}

/** Answers get_template, save_template, publish_template and delete_template on the core's stand-in, with state. */
export function installTemplates(portal: AuditPortal, templates: Row[] = [], next = { template: 50, section: 500, question: 5000 }): TemplatesStandIn {
  const state: TemplatesStandIn = { templates, next, log: [] };
  portal.templates = templates;

  const find = (id: unknown): Row | undefined => templates.find((row) => row.id === number(id) && row.is_archived !== 1);

  portal.overrides['read:get_template'] = (request: FakeRequest) => {
    // The website answers an archived template too. The list is the place that hides it.
    const row = templates.find((item) => item.id === number(request.query.id));
    if (row === undefined) return notFound('Template not found');
    return ok({ template: { ...row, sections: list(row.sections).map((own) => ({ ...own, questions: list(own.questions) })) } }, TEST_META);
  };

  portal.overrides['write:save_template'] = (request: FakeRequest) => {
    const body = (typeof request.body === 'object' && request.body !== null ? request.body : {}) as Row;
    state.log.push({ action: 'save_template', body });
    const name = body.name;
    if (typeof name !== 'string' || name.trim() === '') return apiError('server_error', "Something went wrong on the server. Try again.", 500, { reason: 'ref:test' });
    let row = body.id ? find(body.id) : undefined;
    if (row === undefined) {
      row = rawTemplate(state.next.template, { name, is_published: 0, created_by: 9, created_at: NOW, updated_at: NOW, creator_name: 'Test Manager' });
      state.next.template += 1;
      templates.unshift(row);
    }
    const previous = list(row.sections);
    const sections = list(body.sections).map((sent, sectionIndex) => {
      let own = sent.id ? previous.find((candidate) => candidate.id === number(sent.id)) : undefined;
      if (own === undefined) own = { id: state.next.section++, created_at: NOW };
      const ownQuestions = list(own.questions);
      const questions = list(sent.questions).map((item: Row, questionIndex: number) => {
        let questionRow = item.id ? ownQuestions.find((candidate) => candidate.id === number(item.id)) : undefined;
        if (questionRow === undefined) questionRow = { id: state.next.question++, created_at: NOW };
        Object.assign(questionRow, {
          section_id: own?.id,
          type: item.type ?? 'yes_no_na',
          label: item.label,
          required: item.required ? 1 : 0,
          scoring_weight: item.scoring_weight ?? 1,
          auto_fail: item.auto_fail ? 1 : 0,
          logic_json: item.logic_json ?? null,
          options_json: item.options_json ?? null,
          sort_order: questionIndex,
        });
        return questionRow;
      });
      Object.assign(own, { template_id: row?.id, name: sent.name, sort_order: sectionIndex, repeat_enabled: sent.repeat_enabled ? 1 : 0, questions });
      return own;
    });
    Object.assign(row, {
      name,
      description: body.description ?? null,
      category: body.category ?? null,
      icon_color: body.icon_color ?? '#F3955F',
      scoring_enabled: body.scoring_enabled ? 1 : 0,
      auto_fail_enabled: body.auto_fail_enabled ? 1 : 0,
      sections,
      section_count: sections.length,
      question_count: sections.reduce((total, own) => total + list(own.questions).length, 0),
      version: (number(row.version) ?? 1) + 1,
      updated_at: NOW,
    });
    return ok({ id: row.id }, TEST_META);
  };

  portal.overrides['write:publish_template'] = (request: FakeRequest) => {
    const body = (typeof request.body === 'object' && request.body !== null ? request.body : {}) as Row;
    state.log.push({ action: 'publish_template', body });
    const row = find(body.id);
    if (row === undefined) return ok({}, TEST_META);
    row.is_published = body.publish ? 1 : 0;
    return ok({}, TEST_META);
  };

  portal.overrides['write:delete_template'] = (request: FakeRequest) => {
    const body = (typeof request.body === 'object' && request.body !== null ? request.body : {}) as Row;
    state.log.push({ action: 'delete_template', body });
    const row = find(body.id);
    if (row !== undefined) row.is_archived = 1;
    return ok({}, TEST_META);
  };

  return state;
}
