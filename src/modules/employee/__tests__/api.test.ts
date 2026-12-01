import { ApiError, configureApi, type FetchLike } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { FAKE_BASE_URL, createFakeServer, type FakeServer } from '@/testing/fakeServer';
import { validationFailed } from '@/testing/envelope';

import {
  DEFAULT_LIST_FILTERS,
  PAGE_SIZE,
  checkEmployee,
  createEmployee,
  deleteEmployee,
  fetchEmployee,
  fetchEmployeeOptions,
  fetchEmployeePage,
  listQuery,
  resetEmployeePassword,
  statusPath,
  updateEmployee,
  uploadEmployeeAvatar,
} from '../api';
import { OPTIONS_BODY, installEmployeeRoutes, person } from '../testing/fixtures';

let server: FakeServer;

beforeEach(() => {
  server = createFakeServer();
  installEmployeeRoutes(server, [person(1), person(2), person(3, { status: 'Inactive' })]);
  const token = server.issueToken('hrHod');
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

describe('listQuery', () => {
  it('leaves out an empty search and an empty filter', () => {
    expect(listQuery(DEFAULT_LIST_FILTERS)).toEqual({
      status: 'active',
      q: undefined,
      department: undefined,
      verification: undefined,
      cursor: undefined,
      limit: PAGE_SIZE,
    });
  });

  it('trims the search and passes the filters and the cursor', () => {
    expect(listQuery({ status: 'inactive', q: '  Test  ', department: 'Test Rooms', verification: 'unverified' }, 'abc')).toEqual({
      status: 'inactive',
      q: 'Test',
      department: 'Test Rooms',
      verification: 'unverified',
      cursor: 'abc',
      limit: 25,
    });
  });
});

describe('reads', () => {
  it('reads a page of the list and its paging meta', async () => {
    const result = await fetchEmployeePage(DEFAULT_LIST_FILTERS, undefined);
    expect(result.data.map((p) => p.id)).toEqual([501, 502]);
    expect(result.meta).toMatchObject({ next_cursor: null, has_more: false, total: 2 });
    const [sent] = server.requests('GET /hr/employees');
    expect(sent.query).toEqual({ status: 'active', limit: '25' });
    expect(sent.bearer).toBeTruthy();
  });

  it('sends the filters under the names of the web form', async () => {
    await fetchEmployeePage({ status: 'inactive', q: 'Test', department: 'Test Rooms', verification: 'verified' }, '25');
    expect(server.requests('GET /hr/employees')[0].query).toEqual({
      status: 'inactive',
      q: 'Test',
      department: 'Test Rooms',
      verification: 'verified',
      cursor: '25',
      limit: '25',
    });
  });

  it('reads the options and one person', async () => {
    const options = await fetchEmployeeOptions();
    expect(options.departments).toEqual(OPTIONS_BODY.departments);
    expect(options.flags).toHaveLength(2);
    const detail = await fetchEmployee(501);
    expect(detail).toMatchObject({ id: 501, role: 'Employee', manageable: true });
    await expect(fetchEmployee(999)).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });
});

describe('writes', () => {
  it('checks a staff ID, an email and a phone number without a write', async () => {
    const answer = await checkEmployee({ staff_id: 'TP9001', email: 'nobody@example.test' });
    expect(answer).toEqual({ staff_id_exists: true, email_exists: false, phone_exists: false });
    expect(server.requests('POST /hr/employees/check')[0].body).toEqual({ staff_id: 'TP9001', email: 'nobody@example.test' });
  });

  it('adds a person with the key it is given and reads the detail it answers', async () => {
    const detail = await createEmployee(
      { name: 'Test New', staff_id: 'TP9020', email: 'new@example.test', department: 'Test Rooms', position: 'Test Clerk', role: 'Employee' },
      'key-create-1',
    );
    expect(detail.staff_id).toBe('TP9020');
    expect(server.requests('POST /hr/employees')[0]).toMatchObject({ idempotencyKey: 'key-create-1', status: 201 });
  });

  it('turns a 422 into an ApiError with the field messages', async () => {
    server.post('/hr/employees', validationFailed({ email: ['The email has already been taken.'] }), { idempotency: 'required' });
    const error = await createEmployee({ name: 'x' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 422, code: 'validation_failed', fields: { email: ['The email has already been taken.'] } });
  });

  it('changes a person with PATCH', async () => {
    const detail = await updateEmployee('501', { phone_number: '7000777' }, 'key-update-1');
    expect(detail.phone_number).toBe('7000777');
    expect(server.requests('PATCH /hr/employees/:id')[0]).toMatchObject({ path: '/hr/employees/501', idempotencyKey: 'key-update-1' });
  });

  it('deletes with the staff ID as confirmation', async () => {
    await deleteEmployee(501, ' TP9001 ');
    const [sent] = server.requests('DELETE /hr/employees/:id');
    expect(sent.body).toEqual({ confirm_staff_id: 'TP9001' });
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it('resets the password and reads back the answer, which holds no password', async () => {
    const answer = await resetEmployeePassword(501, { mode: 'default' });
    expect(answer).toEqual({ mode: 'default', force_change: true });
    expect(server.requests('POST /hr/employees/:id/password-reset')[0].body).toEqual({ mode: 'default' });
    expect(JSON.stringify(server.requests('POST /hr/employees/:id/password-reset')[0].response)).not.toMatch(/password":/);
  });

  it('uploads a photo as multipart', async () => {
    const form = new FormData();
    form.append('image', 'x');
    const answer = await uploadEmployeeAvatar(501, form);
    expect(answer.avatar_url).toBe('https://portal.test/assets/images/new-photo.jpg');
    expect(server.requests('POST /hr/employees/:id/avatar')[0].path).toBe('/hr/employees/501/avatar');
  });

  it('names the status path of a person', () => {
    expect(statusPath(501)).toBe('/hr/employees/501/status');
    expect(statusPath('7')).toBe('/hr/employees/7/status');
  });
});
