import { ApiError, configureApi, type FetchLike } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { apiError } from '@/testing/envelope';
import { FAKE_BASE_URL, createFakeServer, type FakeServer } from '@/testing/fakeServer';

import {
  SAVE_FAILED_MESSAGE,
  TooManyPeopleError,
  applyTemplate,
  fetchCatalog,
  fetchHistory,
  fetchPeoplePage,
  fetchPerson,
  fetchStats,
  fetchTemplates,
  previewFilter,
  previewTemplate,
  setAuditRole,
  setBulk,
  setByFilter,
  setFlag,
  setHousekeepingRole,
  tooManyPeopleMessage,
  writeFailureMessage,
} from '../api';
import { NO_FILTERS, PEOPLE_PER_PAGE } from '../schemas';
import { installPermissionRoutes, people, person } from '../testing/fixtures';

let server: FakeServer;

beforeEach(() => {
  server = createFakeServer();
  installPermissionRoutes(server, { people: people(30) });
  const token = server.issueToken('admin');
  configureApi({
    baseUrl: FAKE_BASE_URL,
    appVersion: '3.0.0',
    buildNumber: '1',
    platform: 'ios',
    fetch: server.fetch as FetchLike,
    getToken: () => token,
    random: () => 0,
  });
});

afterEach(() => {
  resetApiConfig();
});

describe('reads', () => {
  it('reads the catalog, the stats, one person, the history and the templates', async () => {
    expect((await fetchCatalog()).flags).toHaveLength(18);
    expect(await fetchStats()).toMatchObject({ total: 30 });
    expect(await fetchPerson(605)).toMatchObject({ id: 605, name: 'Test Person 05' });
    expect(await fetchHistory(605)).toEqual([]);
    expect((await fetchTemplates()).map((t) => t.name)).toEqual(['Front desk', 'Nothing']);
  });

  it('asks for a person by id and never reads the list for it', async () => {
    await fetchPerson('605');
    expect(server.requests('GET /admin/permissions/users/:id')).toHaveLength(1);
    expect(server.requests('GET /admin/permissions/users')).toHaveLength(0);
  });

  it('answers a 404 for an unknown person as an ApiError', async () => {
    await expect(fetchPerson(999)).rejects.toMatchObject({ status: 404, code: 'not_found' });
    await expect(fetchPerson(999)).rejects.toBeInstanceOf(ApiError);
  });
});

describe('the people list pages by number and hands the query layer a cursor', () => {
  it('asks for page 1 first and says the next cursor is "2"', async () => {
    const first = await fetchPeoplePage(NO_FILTERS, undefined);
    expect(first.data).toHaveLength(PEOPLE_PER_PAGE);
    expect(first.meta).toMatchObject({ page: 1, per_page: 24, total: 30, next_cursor: '2', has_more: true });
    expect(server.requests('GET /admin/permissions/users')[0].query).toMatchObject({ page: '1' });
  });

  it('asks for the page the cursor names, and ends at the last page', async () => {
    const second = await fetchPeoplePage(NO_FILTERS, '2');
    expect(second.data).toHaveLength(6);
    expect(second.meta).toMatchObject({ page: 2, next_cursor: null, has_more: false });
    expect(server.requests('GET /admin/permissions/users').at(-1)?.query).toMatchObject({ page: '2' });
  });

  it('sends the filters named as the web form does, and leaves the empty ones out', async () => {
    await fetchPeoplePage({ search: 'Test', department: 'Test Kitchen', role: 'Employee', hasPermission: 'can_post_feed' }, undefined);
    expect(server.requests('GET /admin/permissions/users')[0].query).toEqual({
      department: 'Test Kitchen',
      role: 'Employee',
      search: 'Test',
      has_permission: 'can_post_feed',
      page: '1',
    });
    await fetchPeoplePage(NO_FILTERS, undefined);
    expect(server.requests('GET /admin/permissions/users').at(-1)?.query).toEqual({ page: '1' });
  });

  it('treats a cursor it cannot read as page 1', async () => {
    await fetchPeoplePage(NO_FILTERS, 'nonsense');
    expect(server.requests('GET /admin/permissions/users')[0].query).toMatchObject({ page: '1' });
  });
});

describe('writes carry real booleans and an idempotency key', () => {
  it('switches one flag with {permission, value} and a boolean', async () => {
    const answer = await setFlag(601, 'can_post_feed', true);
    expect(answer.flags.can_post_feed).toBe(true);
    const [sent] = server.requests('PATCH /admin/permissions/users/:id');
    expect(sent.body).toEqual({ permission: 'can_post_feed', value: true });
    expect(typeof (sent.body as { value: unknown }).value).toBe('boolean');
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it('sends a bulk change as ids and booleans, ids sorted and once each', async () => {
    const answer = await setBulk([603, 601, 601, 602], { can_post_feed: true, gatepass_approval: false });
    expect(answer.updated).toBe(3);
    const [sent] = server.requests('POST /admin/permissions/bulk');
    expect(sent.body).toEqual({ user_ids: [601, 602, 603], permissions: { can_post_feed: true, gatepass_approval: false } });
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it('turns anything that is not the boolean true into false, never the text "false"', async () => {
    await setBulk([601], { can_post_feed: 'false' as unknown as boolean, gatepass_approval: 1 as unknown as boolean });
    const [sent] = server.requests('POST /admin/permissions/bulk');
    expect((sent.body as { permissions: unknown }).permissions).toEqual({ can_post_feed: false, gatepass_approval: false });
  });

  it('refuses more than 200 people before any request is made', async () => {
    const many = Array.from({ length: 201 }, (_, i) => i + 1);
    await expect(setBulk(many, { can_post_feed: true })).rejects.toBeInstanceOf(TooManyPeopleError);
    await expect(previewTemplate(1, many)).rejects.toBeInstanceOf(TooManyPeopleError);
    await expect(applyTemplate(1, many)).rejects.toBeInstanceOf(TooManyPeopleError);
    expect(server.requests()).toHaveLength(0);
    // 200 is allowed; a repeated id counts once.
    const exact = Array.from({ length: 200 }, (_, i) => i + 1);
    await expect(setBulk([...exact, 1, 2], { can_post_feed: true })).resolves.toMatchObject({ updated: 0 });
  });

  it('previews a by-filter change, then applies it', async () => {
    expect(await previewFilter('department', 'Test Kitchen')).toEqual({ count: 15 });
    const answer = await setByFilter('role', 'Employee', { can_post_feed: true });
    expect(answer.updated).toBe(30);
    const [preview] = server.requests('POST /admin/permissions/by-filter/preview');
    expect(preview.body).toEqual({ filter_type: 'department', filter_value: 'Test Kitchen' });
    expect(preview.idempotencyKey).toBeTruthy();
    const [write] = server.requests('POST /admin/permissions/by-filter');
    expect(write.body).toEqual({ filter_type: 'role', filter_value: 'Employee', permissions: { can_post_feed: true } });
  });

  it('previews and applies a template for the picked people', async () => {
    expect(await previewTemplate(1, [601, 602])).toEqual({ users: 2, grants: 4, removals: 0 });
    expect(await applyTemplate(1, [602, 601])).toEqual({ updated: 2 });
    expect(server.requests('POST /admin/permissions/templates/apply/preview')[0].body).toEqual({ template_id: 1, user_ids: [601, 602] });
    expect(server.requests('POST /admin/permissions/templates/apply')[0].body).toEqual({ template_id: 1, user_ids: [601, 602] });
  });

  it('sets and clears the two roles, with null for none', async () => {
    expect((await setAuditRole(601, 'viewer')).audit_role).toBe('viewer');
    expect((await setAuditRole(601, null)).audit_role).toBeNull();
    expect((await setHousekeepingRole(601, 'minibar')).housekeeping_role).toBe('minibar');
    expect(server.requests('PUT /admin/permissions/users/:id/audit-role').map((r) => r.body)).toEqual([{ audit_role: 'viewer' }, { audit_role: null }]);
    expect(server.requests('PUT /admin/permissions/users/:id/housekeeping-role')[0].body).toEqual({ housekeeping_role: 'minibar' });
  });

  it('keeps the person of the answer, history included', async () => {
    await setFlag(601, 'can_post_feed', true);
    const log = await fetchHistory(601);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ permission: 'can_post_feed', permission_label: 'Feed posting', old_value: false, new_value: true, source: 'single' });
    // The second identical change writes no second row.
    await setFlag(601, 'can_post_feed', true);
    expect(await fetchHistory(601)).toHaveLength(1);
    expect(person(1).flags.can_post_feed).toBe(false);
  });
});

describe('the sentence of a failed write', () => {
  const failure = (status: number, code: string, message: string) => new ApiError({ status, code, message });

  it('shows the server sentence for a refusal the server explains', () => {
    expect(writeFailureMessage(failure(422, 'validation_failed', 'The value field must be true or false.'))).toBe('The value field must be true or false.');
    expect(writeFailureMessage(failure(403, 'forbidden', "You don't have access to this."))).toBe("You don't have access to this.");
  });

  it('shows "Couldn\'t save. Check your connection." for a lost connection, a 5xx or an empty message', () => {
    expect(writeFailureMessage(failure(0, 'network', 'Network request failed'))).toBe(SAVE_FAILED_MESSAGE);
    expect(writeFailureMessage(failure(503, 'busy', 'Busy.'))).toBe(SAVE_FAILED_MESSAGE);
    expect(writeFailureMessage(failure(422, 'validation_failed', ' '))).toBe(SAVE_FAILED_MESSAGE);
    expect(writeFailureMessage(new Error('boom'))).toBe(SAVE_FAILED_MESSAGE);
    expect(SAVE_FAILED_MESSAGE).toBe("Couldn't save. Check your connection.");
  });

  it('says how many people were picked when there are too many', () => {
    expect(writeFailureMessage(new TooManyPeopleError(201))).toBe(tooManyPeopleMessage(201));
    expect(tooManyPeopleMessage(201)).toContain('201');
    expect(tooManyPeopleMessage(201)).toContain('200');
  });

  it('reads the error of a real refused write', async () => {
    server.failNext(apiError('forbidden', 'Only an Admin can do this.', 403), { match: 'PATCH /admin/permissions/users/:id' });
    const error = await setFlag(601, 'can_post_feed', true).catch((e: unknown) => e);
    expect(writeFailureMessage(error)).toBe('Only an Admin can do this.');
  });
});
