/**
 * A fake portal for the Surveys tests: the survey routes of `api-v1/survey.md` over a small in-memory state, answering in the
 * v1 envelope as the real controllers do. Only tests import it. Made-up rounds, departments and answers (no real people).
 */
import {
  apiError,
  created,
  createFakeServer,
  noContent,
  notFound,
  ok,
  validationFailed,
  type FakeServer,
} from '@/testing';

/** The capabilities of a person who may use the module. */
export const SURVEY_CAPS = ['survey.access', 'survey.manage', 'survey.menu'];

export interface SeedLink {
  id: number;
  name: string;
  is_open?: boolean;
  responses?: number;
}

export interface SeedRound {
  id: number;
  title: string;
  status?: 'open' | 'closed';
  created_at?: string;
  links: SeedLink[];
}

export const PUBLIC_BASE = 'https://portal.example.test/survey/';

export interface PortalLink {
  id: number;
  name: string;
  token: string;
  is_open: boolean;
  responses: number;
}

export interface PortalRound {
  id: number;
  title: string;
  status: 'open' | 'closed';
  created_at: string;
  links: PortalLink[];
}

/** The public address of a link, with a made-up token. */
export function urlOf(linkId: number): string {
  return `${PUBLIC_BASE}token${linkId}`;
}

export const PROFILE = [
  { key: 'gender', label: 'Gender', options: [{ key: 'male', label: 'Male' }, { key: 'female', label: 'Female' }] },
  { key: 'level', label: 'Level', options: [{ key: 'a', label: 'Level A' }, { key: 'b', label: 'Level B' }] },
  { key: 'tenure', label: 'Tenure', options: [{ key: 'lt1', label: 'Under 1 year' }, { key: 'gt5', label: 'Over 5 years' }] },
];

export const LANGUAGES = { en: 'English', bn: 'Bangla', dv: 'Dhivehi' };

export const SEED: SeedRound[] = [
  {
    id: 2,
    title: 'Test round 2027',
    status: 'open',
    created_at: '2026-11-23T09:30:00+05:00',
    links: [
      { id: 11, name: 'Test Front Office', is_open: true, responses: 4 },
      { id: 12, name: 'Test Spa', is_open: false, responses: 0 },
    ],
  },
  {
    id: 1,
    title: 'Test round 2026',
    status: 'closed',
    created_at: '2025-11-10T08:00:00+05:00',
    links: [{ id: 5, name: 'Test Kitchen', is_open: false, responses: 9 }],
  },
];

/** What the results of the default round say; each test may replace it with `portal.results = (filters) => ...`. */
export function defaultResults(filters: Record<string, string> = {}) {
  const filtered = Object.keys(filters).length > 0;
  return {
    total: filtered ? 2 : 4,
    links: [
      { id: 11, name: 'Test Front Office', count: filtered ? 2 : 4 },
      { id: 12, name: 'Test Spa', count: 0 },
    ],
    sections: [
      { key: 'pride', title: 'Pride', overall: 4.2, by_link: { '11': 4.2, '12': null } },
      { key: 'wellbeing', title: 'Wellbeing', overall: null, by_link: { '11': null, '12': null } },
    ],
    questions: [
      { key: 'pride_1', section: 'pride', text: 'I am proud to work here', avg: 4.25, counts: { '1': 0, '2': 0, '3': 1, '4': 1, '5': 2 }, answered: 4 },
      { key: 'wellbeing_1', section: 'wellbeing', text: 'I get enough rest', avg: null, counts: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }, answered: 0 },
    ],
  };
}

export const DHIVEHI_TEXT = 'ވަންޑަ ހުރީ';

export function defaultSuggestions() {
  return [
    { department: 'Test Front Office', language: 'en', question_key: 'facilities_suggestions', question: 'What would improve the facilities?', text: 'More hot water in the block.' },
    { department: 'Test Front Office', language: 'dv', question_key: 'facilities_suggestions', question: 'What would improve the facilities?', text: DHIVEHI_TEXT },
    { department: 'Test Spa', language: 'en', question_key: 'training_suggestions', question: 'What training would help?', text: 'A first aid course.' },
  ];
}

export interface Portal {
  server: FakeServer;
  rounds: PortalRound[];
  /** Replace to change what `GET /surveys/{id}/results` answers. Gets the filters of the request. */
  results: (filters: Record<string, string>, roundId: number) => unknown;
  suggestions: (filters: Record<string, string>, roundId: number) => unknown[];
}

const FILTER_KEYS = ['link', 'gender', 'level', 'tenure', 'language'];

function filtersOf(query: Record<string, unknown>): Record<string, string> {
  const filters: Record<string, string> = {};
  for (const key of FILTER_KEYS) {
    const value = query[key];
    if (typeof value === 'string' && value !== '') filters[key] = value;
  }
  return filters;
}

/** A portal that keeps rounds and links in memory and answers as the real one does (D-BE-05). */
export function surveyPortal(seed: SeedRound[] = SEED, server: FakeServer = createFakeServer()): Portal {
  const rounds: PortalRound[] = seed.map((round) => ({
    id: round.id,
    title: round.title,
    status: round.status ?? 'open',
    created_at: round.created_at ?? '2026-11-01T09:00:00+05:00',
    links: round.links.map((link) => ({
      id: link.id,
      name: link.name,
      token: `token${link.id}`,
      is_open: link.is_open ?? true,
      responses: link.responses ?? 0,
    })),
  }));
  let nextRoundId = 100;
  let nextLinkId = 500;

  const portal: Portal = {
    server,
    rounds,
    results: (filters) => defaultResults(filters),
    suggestions: () => defaultSuggestions(),
  };

  const roundOf = (id: unknown) => rounds.find((round) => round.id === Number(id));
  const linkOf = (id: unknown) => {
    for (const round of rounds) {
      const link = round.links.find((item) => item.id === Number(id));
      if (link) return { round, link };
    }
    return null;
  };
  const roundRow = (round: PortalRound) => ({
    id: round.id,
    title: round.title,
    status: round.status,
    responses_count: round.links.reduce((sum, link) => sum + link.responses, 0),
    links_count: round.links.length,
    created_at: round.created_at,
  });
  const linkRow = (link: PortalLink) => ({ id: link.id, name: link.name, url: `${PUBLIC_BASE}${link.token}`, is_open: link.is_open, responses: link.responses });

  server.get('/surveys', () => ok([...rounds].sort((a, b) => b.id - a.id).map(roundRow)));

  server.post(
    '/surveys',
    (req) => {
      const title = String((req.body as { title?: unknown } | null)?.title ?? '').trim();
      if (title === '') return validationFailed({ title: ['The title field is required.'] });
      if (title.length > 160) return validationFailed({ title: ['The title must not be greater than 160 characters.'] });
      const last = [...rounds].sort((a, b) => b.id - a.id)[0];
      const round: PortalRound = {
        id: nextRoundId++,
        title,
        status: 'open',
        created_at: '2026-11-23T10:00:00+05:00',
        links: (last?.links ?? []).map((link) => {
          const id = nextLinkId++;
          return { id, name: link.name, token: `token${id}`, is_open: true, responses: 0 };
        }),
      };
      rounds.push(round);
      return created(roundRow(round));
    },
    { idempotency: 'required' },
  );

  server.get('/surveys/:id', (req) => {
    const round = roundOf(req.params.id);
    if (!round) return notFound();
    return ok({
      survey: { id: round.id, title: round.title, status: round.status },
      links: round.links.map(linkRow),
      profile: PROFILE,
      languages: LANGUAGES,
    });
  });

  server.patch(
    '/surveys/:id',
    (req) => {
      const round = roundOf(req.params.id);
      if (!round) return notFound();
      const body = (req.body ?? {}) as { title?: unknown; status?: unknown };
      if (typeof body.title === 'string') {
        const title = body.title.trim();
        if (title === '') return validationFailed({ title: ['The title field is required.'] });
        round.title = title;
      }
      if (body.status === 'open' || body.status === 'closed') round.status = body.status;
      return ok(roundRow(round));
    },
    { idempotency: 'required' },
  );

  server.post(
    '/surveys/:id/links',
    (req) => {
      const round = roundOf(req.params.id);
      if (!round) return notFound();
      const name = String((req.body as { department_name?: unknown } | null)?.department_name ?? '').trim();
      if (name === '') return validationFailed({ department_name: ['The department name field is required.'] });
      const id = nextLinkId++;
      const link: PortalLink = { id, name, token: `token${id}`, is_open: true, responses: 0 };
      round.links.push(link);
      return created(linkRow(link));
    },
    { idempotency: 'required' },
  );

  server.get('/surveys/links/:id', (req) => {
    const found = linkOf(req.params.id);
    return found ? ok(linkRow(found.link)) : notFound();
  });

  server.patch(
    '/surveys/links/:id',
    (req) => {
      const found = linkOf(req.params.id);
      if (!found) return notFound();
      const body = (req.body ?? {}) as { department_name?: unknown; is_open?: unknown };
      if (typeof body.department_name === 'string') {
        const name = body.department_name.trim();
        if (name === '') return validationFailed({ department_name: ['The department name field is required.'] });
        found.link.name = name;
      }
      if (typeof body.is_open === 'boolean') found.link.is_open = body.is_open;
      return ok(linkRow(found.link));
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/surveys/links/:id',
    (req) => {
      const found = linkOf(req.params.id);
      if (!found) return notFound();
      if (found.link.responses > 0) {
        return apiError('conflict', 'This link already has responses, so it cannot be deleted. Close it instead.', 409, { reason: 'has_responses' });
      }
      found.round.links = found.round.links.filter((link) => link.id !== found.link.id);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.get('/surveys/:id/results', (req) => {
    const round = roundOf(req.params.id);
    return round ? ok(portal.results(filtersOf(req.query), round.id)) : notFound();
  });

  server.get('/surveys/:id/suggestions', (req) => {
    const round = roundOf(req.params.id);
    return round ? ok({ rows: portal.suggestions(filtersOf(req.query), round.id) }) : notFound();
  });

  return portal;
}
