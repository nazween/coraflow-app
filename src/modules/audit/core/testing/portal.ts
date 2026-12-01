/**
 * A stand-in for the CoraAudit gateway of the portal, for tests of the audit screens (task C-APP-AUD-01). Tests only: the app never
 * imports it. The later audit tasks may import it too and add the actions their screens call.
 *
 *   const portal = installAuditRoutes(server, { inspections: [rawInspection(1, { status: 'completed', score: '92.50' })] });
 *
 * It answers `GET /audit/read/:action` and `POST /audit/write/:action` the way the website's dispatcher does (audit.md): the website's own
 * key names, scores as text or numbers, flags as 0 and 1, dates as "Y-m-d H:i:s", `meta: {tz, datetime_format}`, and a 404 for a name in
 * neither list. It keeps state, so a created or deleted inspection shows in the next list. Everybody it serves is made up.
 *
 * The rows (`rawInspection`, `rawTemplate`, ...) are in `./fixtures`, which loads nothing of the app; they are passed on here so a
 * screen test imports everything from one place.
 */
import { apiError, notFound, ok, type FakeReply, type FakeRequest, type FakeServer, type Handler } from '@/testing';

import { READ_ACTIONS, WRITE_ACTIONS } from '../../api';
import { TEST_META, defaultLocations, defaultTemplates, rawInspection, type Row } from './fixtures';

// The rows of the website's tables, for a test's seed. Kept in a file of their own so a pure test does not load the app shell; passed on
// here so a screen test imports everything from one place.
export {
  TEST_META,
  defaultLocations,
  defaultTemplates,
  rawActivity,
  rawInspection,
  rawSchedule,
  rawTemplate,
  rawUser,
  type Row,
} from './fixtures';

export interface AuditPortal {
  templates: Row[];
  locations: Row[];
  inspections: Row[];
  actions: Row[];
  schedules: Row[];
  users: Row[];
  employees: Row[];
  activity: Row[];
  /** The id the next created inspection gets. */
  nextInspectionId: number;
  /**
   * Answers a test wants to decide itself, by `read:<action>` or `write:<action>` (for example `read:dashboard_stats`): a ready reply
   * (`forbidden()`), or a handler (which may wait for a gate). They take the place of the stand-in's own answer for that one action.
   */
  overrides: Record<string, FakeReply | Handler>;
}

// ---------------------------------------------------------------------------------------------------------
// The routes
// ---------------------------------------------------------------------------------------------------------

const FAMILIES: Record<string, string> = { snagging: 'Snagging', mod: 'Manager on Duty', minibar_checklist: 'Minibar Checklist' };

/** The website's `ucfirst()` of a status: "In_progress", "Completed". The search answers it as the second line of a hit. */
function ucfirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function asNumber(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function decodeBase64Url(text: string): unknown {
  return JSON.parse(Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
}

/** The input of a read: the query string, with the base64url JSON of `input` merged over it. */
export function readInput(request: FakeRequest): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(request.query)) if (name !== 'input') input[name] = value;
  const packed = request.query.input;
  if (typeof packed === 'string' && packed !== '') Object.assign(input, decodeBase64Url(packed) as Record<string, unknown>);
  return input;
}

function templateOf(portal: AuditPortal, id: unknown): Row | undefined {
  return portal.templates.find((template) => template.id === asNumber(id));
}

function readAnswer(portal: AuditPortal, action: string, input: Record<string, unknown>): Row | FakeReply {
  switch (action) {
    case 'dashboard_stats': {
      const recent = [...portal.inspections].sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
      const completed = portal.inspections.filter((row) => row.status === 'completed');
      const scores = completed.map((row) => asNumber(row.score)).filter((value): value is number => value !== null);
      const byTemplate: Record<string, Row[]> = {};
      for (const [key, name] of Object.entries(FAMILIES)) byTemplate[key] = recent.filter((row) => row.template_name === name).slice(0, 50);
      return {
        inspections_this_month: portal.inspections.length,
        avg_score: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : 0,
        open_actions: portal.actions.filter((row) => row.status === 'open' || row.status === 'in_progress').length,
        active_templates: portal.templates.filter((row) => row.is_published === 1 && row.is_archived === 0).length,
        recent_inspections: recent.slice(0, 10),
        recent_by_template: byTemplate,
        recent_activity: portal.activity.slice(0, 15),
      };
    }
    case 'get_inspections': {
      let rows = [...portal.inspections].sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
      if (typeof input.status === 'string' && input.status !== '') rows = rows.filter((row) => row.status === input.status);
      if (typeof input.template_name === 'string' && input.template_name !== '') rows = rows.filter((row) => row.template_name === input.template_name);
      const limit = asNumber(input.limit) ?? 100;
      const offset = asNumber(input.offset) ?? 0;
      return { inspections: rows.slice(offset, offset + limit) };
    }
    case 'get_templates': {
      const published = input.published_only === '1' || input.published_only === true || input.published_only === 'true';
      return { templates: portal.templates.filter((row) => row.is_archived === 0 && (!published || row.is_published === 1)) };
    }
    case 'get_locations':
      return { locations: portal.locations };
    case 'get_upcoming_inspections':
      return { upcoming: portal.schedules };
    case 'get_users':
      return { users: portal.users };
    case 'get_all_employees':
      return { employees: portal.employees };
    case 'get_actions':
      return { actions: portal.actions };
    case 'search': {
      const needle = String(input.query ?? '').toLowerCase();
      const hits: Row[] = [];
      for (const template of portal.templates) {
        if (String(template.name).toLowerCase().includes(needle)) hits.push({ type: 'template', title: template.name, subtitle: 'Template', url: `https://portal.example.test/audit/template_builder?id=${String(template.id)}` });
      }
      for (const inspection of portal.inspections) {
        if (String(inspection.title).toLowerCase().includes(needle)) {
          const page = inspection.status === 'in_progress' ? 'run' : 'report';
          hits.push({ type: 'inspection', title: inspection.title, subtitle: ucfirst(String(inspection.status)), url: `https://portal.example.test/audit/${page}/${String(inspection.id)}` });
        }
      }
      for (const action of portal.actions) {
        if (String(action.title).toLowerCase().includes(needle)) hits.push({ type: 'action', title: action.title, subtitle: ucfirst(String(action.status)), url: `https://portal.example.test/audit/actions?highlight=${String(action.id)}` });
      }
      return { results: hits };
    }
    default:
      return notFound('Unknown audit action.');
  }
}

function writeAnswer(portal: AuditPortal, action: string, input: Record<string, unknown>, request: FakeRequest): Row | FakeReply {
  switch (action) {
    case 'create_inspection': {
      const template = templateOf(portal, input.template_id);
      if (!template) return notFound('Template not found');
      const mine = request.user?.me.user.id;
      const existing = portal.inspections.find((row) => row.template_id === template.id && row.status === 'in_progress' && (mine === undefined || row.inspector_id === mine));
      if (existing) return { existing_id: existing.id, title: existing.title, started_at: existing.started_at, message: 'You already have an active inspection for this template' };
      const id = portal.nextInspectionId++;
      const villa = template.name === 'Snagging' && ['BV', 'LV', 'BOTH'].includes(String(input.villa_selection)) ? input.villa_selection : null;
      portal.inspections.push(
        rawInspection(id, {
          template_id: template.id,
          template_name: template.name,
          inspector_id: mine ?? 7,
          location_id: asNumber(input.location_id),
          location_name: portal.locations.find((row) => row.id === asNumber(input.location_id))?.name ?? null,
          villa_selection: villa,
          started_at: '2026-11-24 08:00:00',
        }),
      );
      return { id };
    }
    case 'delete_inspection': {
      const id = asNumber(input.id);
      portal.inspections = portal.inspections.filter((row) => row.id !== id);
      return {};
    }
    case 'complete_inspection': {
      const id = asNumber(input.inspection_id);
      const row = portal.inspections.find((candidate) => candidate.id === id);
      if (!row) return notFound('Not found');
      Object.assign(row, { status: 'completed', score: '88.00', completed_at: '2026-11-24 09:00:00' });
      return { score: '88.00' };
    }
    case 'save_answers': {
      const id = asNumber(input.inspection_id);
      if (!portal.inspections.some((row) => row.id === id)) return apiError('not_found', 'Not found', 404, { reason: 'inspection_missing' });
      const answers = Array.isArray(input.answers) ? (input.answers as Row[]) : [];
      return { saved: answers.map((answer) => answer.question_id), rejected: [] };
    }
    default:
      return notFound('Unknown audit action.');
  }
}

function isFakeReplyLike(value: unknown): value is FakeReply {
  return typeof value === 'object' && value !== null && 'status' in value && 'headers' in value && 'body' in value;
}

/**
 * Registers `GET /audit/read/:action` and `POST /audit/write/:action` on the fake server and answers from the returned state. A test that
 * needs one answer different (a 403, a held answer) sets `portal.overrides['read:dashboard_stats']`; the fake server matches the first
 * route registered, so a second route with a longer path would never be reached.
 */
export function installAuditRoutes(server: FakeServer, seed: Partial<AuditPortal> = {}): AuditPortal {
  const portal: AuditPortal = {
    templates: seed.templates ?? defaultTemplates(),
    locations: seed.locations ?? defaultLocations(),
    inspections: seed.inspections ?? [],
    actions: seed.actions ?? [],
    schedules: seed.schedules ?? [],
    users: seed.users ?? [],
    employees: seed.employees ?? [],
    activity: seed.activity ?? [],
    nextInspectionId: seed.nextInspectionId ?? 100,
    overrides: seed.overrides ?? {},
  };

  server.get('/audit/read/:action', (request) => {
    const action = request.params.action;
    if (!(READ_ACTIONS as readonly string[]).includes(action)) return notFound('Unknown audit action.');
    const custom = portal.overrides[`read:${action}`];
    if (custom !== undefined) return typeof custom === 'function' ? custom(request, server) : custom;
    const answer = readAnswer(portal, action, readInput(request));
    return isFakeReplyLike(answer) ? answer : ok(answer, TEST_META);
  });

  server.post(
    '/audit/write/:action',
    (request) => {
      const action = request.params.action;
      if (!(WRITE_ACTIONS as readonly string[]).includes(action)) return notFound('Unknown audit action.');
      const custom = portal.overrides[`write:${action}`];
      if (custom !== undefined) return typeof custom === 'function' ? custom(request, server) : custom;
      const body = typeof request.body === 'object' && request.body !== null ? (request.body as Record<string, unknown>) : {};
      const answer = writeAnswer(portal, action, body, request);
      if (isFakeReplyLike(answer)) return answer;
      return ok(answer, TEST_META);
    },
    { idempotency: 'required' },
  );

  return portal;
}
