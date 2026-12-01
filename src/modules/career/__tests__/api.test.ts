import { ApiError, configureApi, type FetchLike } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { ok } from '@/testing/envelope';
import { FAKE_BASE_URL, createFakeServer, type FakeServer } from '@/testing/fakeServer';

import {
  APPLICANT_PAGE_SIZE,
  DEFAULT_JOB_FILTERS,
  JOB_PAGE_SIZE,
  applicantStatusPath,
  createJob,
  cvPath,
  deleteJob,
  fetchApplicantPage,
  fetchJob,
  fetchJobOptions,
  fetchJobPage,
  jobListQuery,
  publishConflict,
  publishJob,
  unpublishJob,
  updateJob,
} from '../api';
import { applicant, installCareerRoutes, job, type CareerRoutes } from '../testing/fixtures';

let server: FakeServer;
let state: CareerRoutes;

beforeEach(() => {
  server = createFakeServer();
  const jobs = Array.from({ length: 17 }, (_, index) => job(index + 1));
  jobs[0].is_published = true;
  state = installCareerRoutes(
    server,
    jobs,
    Array.from({ length: 60 }, (_, index) => applicant(index + 1, 101, { status: index % 2 === 0 ? 'pending' : 'shortlisted' })),
  );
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

describe('jobListQuery', () => {
  it('leaves out "all", an empty department and page 1', () => {
    expect(jobListQuery(DEFAULT_JOB_FILTERS, 1)).toEqual({ status: undefined, department: undefined, page: undefined });
  });

  it('passes the status, the department and a later page', () => {
    expect(jobListQuery({ status: 'draft', department: 'Test Rooms' }, 3)).toEqual({ status: 'draft', department: 'Test Rooms', page: 3 });
  });
});

describe('fetchJobPage', () => {
  it('reads page 1 and says there is a next page, as a cursor', async () => {
    const { data, meta } = await fetchJobPage(DEFAULT_JOB_FILTERS, undefined);
    expect(data).toHaveLength(JOB_PAGE_SIZE);
    expect(meta).toMatchObject({ page: 1, per_page: 15, total: 17, next_cursor: '2', has_more: true });
    expect(server.requests('GET /hr/careers')[0].query).toEqual({});
  });

  it('reads the next page from the cursor and ends the paging on the last one', async () => {
    const { data, meta } = await fetchJobPage(DEFAULT_JOB_FILTERS, '2');
    expect(data).toHaveLength(2);
    expect(meta).toMatchObject({ page: 2, total: 17, next_cursor: null, has_more: false });
    expect(server.requests('GET /hr/careers')[0].query).toEqual({ page: '2' });
  });

  it('sends the filters named as the website names them', async () => {
    const { data } = await fetchJobPage({ status: 'published', department: 'Test Kitchen' }, undefined);
    expect(data.map((row) => row.id)).toEqual([101]);
    expect(server.requests('GET /hr/careers')[0].query).toEqual({ status: 'published', department: 'Test Kitchen' });
  });

  it('judges a page by its size when the answer carries no total', async () => {
    server.get('/hr/careers', ok(Array.from({ length: 15 }, (_, index) => ({ id: index + 1, title: 'A' }))));
    expect((await fetchJobPage(DEFAULT_JOB_FILTERS, undefined)).meta.next_cursor).toBe('2');
  });

  it('treats a nonsense cursor as page 1', async () => {
    await fetchJobPage(DEFAULT_JOB_FILTERS, 'abc');
    expect(server.requests('GET /hr/careers')[0].query).toEqual({});
  });
});

describe('the other reads', () => {
  it('reads the pick lists', async () => {
    expect((await fetchJobOptions()).departments).toEqual(['Test Kitchen', 'Test Rooms']);
  });

  it('reads one job with its counts, and encodes the id it was given', async () => {
    const detail = await fetchJob(101);
    expect(detail.applicants_by_status.pending).toBe(30);
    expect(detail.applicants_by_status.shortlisted).toBe(30);
    await expect(fetchJob('../settings')).rejects.toMatchObject({ status: 404 });
    expect(server.requests('GET /hr/careers/:id').at(-1)?.path).toBe('/hr/careers/..%2Fsettings');
  });

  it('reads a cursor page of applicants with a limit and an optional status', async () => {
    const first = await fetchApplicantPage(101, 'all', undefined);
    expect(first.data).toHaveLength(APPLICANT_PAGE_SIZE);
    expect(first.meta).toMatchObject({ next_cursor: String(APPLICANT_PAGE_SIZE), has_more: true });
    expect(server.requests('GET /hr/careers/:id/applicants')[0].query).toEqual({ limit: String(APPLICANT_PAGE_SIZE) });

    const second = await fetchApplicantPage(101, 'all', first.meta.next_cursor ?? undefined);
    expect(second.data).toHaveLength(10);
    expect(second.meta.has_more).toBe(false);

    const filtered = await fetchApplicantPage(101, 'shortlisted', undefined);
    expect(filtered.data.every((row) => row.status === 'shortlisted')).toBe(true);
    expect(server.requests('GET /hr/careers/:id/applicants').at(-1)?.query).toMatchObject({ status: 'shortlisted' });
  });

  it('answers applicants without the keys the screens must not have', async () => {
    const { data } = await fetchApplicantPage(101, 'all', undefined);
    expect(JSON.stringify(data)).not.toMatch(/203\.0\.113|stored-file-name|ip_address/);
  });
});

describe('the writes', () => {
  const body = {
    title: 'Test New Job',
    department: 'Test Rooms',
    salary_visibility: 'visible',
    start_date: '2026-11-23',
    expired_date: '2026-12-31',
    description: 'Test description.',
  };

  it('creates a job with the key it is given', async () => {
    const detail = await createJob(body, 'key-create-1');
    expect(detail.title).toBe('Test New Job');
    const [sent] = server.requests('POST /hr/careers');
    expect(sent.idempotencyKey).toBe('key-create-1');
    expect(sent.body).toMatchObject({ title: 'Test New Job', department: 'Test Rooms' });
  });

  it('makes a key of its own when none is given', async () => {
    await createJob(body);
    expect(server.requests('POST /hr/careers')[0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('edits a job with PATCH', async () => {
    const detail = await updateJob(101, { ...body, title: 'Test Renamed' }, 'key-edit-1');
    expect(detail.title).toBe('Test Renamed');
    expect(server.requests('PATCH /hr/careers/:id')[0].idempotencyKey).toBe('key-edit-1');
  });

  it('puts the server\'s 422 fields on the error', async () => {
    const error = await createJob({ ...body, title: '' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).fieldError('title')).toBe('The title field is required.');
  });

  it('publishes and unpublishes, and names a 409 by its reason', async () => {
    expect((await publishJob(102, 'k1')).is_published).toBe(true);
    const again = await publishJob(102, 'k2').catch((caught: unknown) => caught);
    expect(publishConflict(again)).toBe('already_published');
    expect((again as ApiError).message).toBe('This job is already published.');

    expect((await unpublishJob(102, 'k3')).is_published).toBe(false);
    const twice = await unpublishJob(102, 'k4').catch((caught: unknown) => caught);
    expect(publishConflict(twice)).toBe('not_published');
  });

  it('answers null for an error that is not a publish conflict', async () => {
    expect(publishConflict(new Error('x'))).toBeNull();
    expect(publishConflict(new ApiError({ status: 409, code: 'conflict', message: 'x', reason: 'something_else' }))).toBeNull();
    expect(publishConflict(new ApiError({ status: 422, code: 'validation_failed', message: 'x', reason: 'already_published' }))).toBeNull();
  });

  it('deletes a job', async () => {
    await deleteJob(103, 'k-delete');
    expect(state.jobs.find((row) => row.id === 103)).toBeUndefined();
    expect(server.requests('DELETE /hr/careers/:id')[0].idempotencyKey).toBe('k-delete');
    await expect(deleteJob(103)).rejects.toMatchObject({ status: 404 });
  });
});

describe('paths', () => {
  it('builds the outbox path of a status change and the path of a CV', () => {
    expect(applicantStatusPath(101, 301)).toBe('/hr/careers/101/applicants/301');
    expect(cvPath('101', '301')).toBe('/hr/careers/101/applicants/301/cv');
  });

  it('encodes a crafted id so that it cannot reach another path', () => {
    expect(applicantStatusPath('1/../../x', '3?y=1')).toBe('/hr/careers/1%2F..%2F..%2Fx/applicants/3%3Fy%3D1');
  });
});
