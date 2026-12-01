/**
 * Test helpers of the Careers module: made-up jobs and applicants (`Test Job 01`, `Test Applicant 01`, addresses on
 * `example.test`, numbers that belong to nobody), the answers of `/hr/careers` on the fake server, and the capability lists
 * of the roles that use the module. Tests only; the app never imports this folder.
 *
 * The fake server is deliberately untidy: every applicant it sends also carries an `ip_address` (the documentation range
 * 203.0.113.0/24) and the name of a stored CV file, the two things the real server never sends. A screen or a cache that
 * shows or keeps either one fails the tests that look for them.
 */
import { apiError, conflict, created, noContent, notFound, ok, page, paged, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

export const OPTIONS_BODY = {
  departments: ['Test Kitchen', 'Test Rooms'],
  salary_visibility: ['visible', 'hidden', 'negotiable'],
  applicant_statuses: ['pending', 'reviewed', 'shortlisted', 'rejected', 'hired'],
};

export type ApplicantStatusName = 'pending' | 'reviewed' | 'shortlisted' | 'rejected' | 'hired';

export interface JobRecord {
  id: number;
  title: string;
  department: string;
  location: string | null;
  vacancies: number | null;
  job_type: string | null;
  is_published: boolean;
  published_at: string | null;
  start_date: string;
  expired_date: string;
  is_expired: boolean;
  slug: string | null;
  status: string;
  experience: string | null;
  age: string | null;
  salary_from: string | null;
  salary_to: string | null;
  salary_visibility: 'visible' | 'hidden' | 'negotiable';
  description: string;
  requirements: string | null;
  benefits: string | null;
  contact_email: string;
  feed_post_id: number | null;
  created_at: string;
  updated_at: string;
}

/** Job number `n` (1 to 99): id 100 + n, a draft that runs to the end of 2026. */
export function job(n: number, overrides: Partial<JobRecord> = {}): JobRecord {
  const digits = String(n).padStart(2, '0');
  return {
    id: 100 + n,
    title: `Test Job ${digits}`,
    department: n % 2 === 0 ? 'Test Rooms' : 'Test Kitchen',
    location: 'Test Site',
    vacancies: 2,
    job_type: 'Full time',
    is_published: false,
    published_at: null,
    start_date: '2026-11-01',
    expired_date: '2026-12-31',
    is_expired: false,
    slug: `test-job-${digits}`,
    status: 'Active',
    experience: '2 years',
    age: '20 to 40',
    salary_from: '1000',
    salary_to: '2000',
    salary_visibility: 'visible',
    description: `Description of test job ${digits}.`,
    requirements: `Requirements of test job ${digits}.`,
    benefits: null,
    contact_email: 'careers@example.test',
    feed_post_id: null,
    created_at: '2026-11-01T09:00:00+05:00',
    updated_at: '2026-11-01T09:00:00+05:00',
    ...overrides,
  };
}

export interface ApplicantRecord {
  id: number;
  job_id: number;
  name: string;
  email: string | null;
  phone: string | null;
  status: ApplicantStatusName;
  applied_at: string | null;
  message: string | null;
  cover_letter: string | null;
  linkedin_url: string | null;
  portfolio_url: string | null;
  expected_salary: string | null;
  availability_date: string | null;
  cv_available: boolean;
  /** The CV's file type (extension only). Left out by default, as an older server would. */
  cv_type?: 'pdf' | 'doc' | 'docx' | null;
}

/** Applicant number `n` (1 to 99) of a job: id 300 + n, newest first when `n` is low. */
export function applicant(n: number, jobId: number, overrides: Partial<ApplicantRecord> = {}): ApplicantRecord {
  const digits = String(n).padStart(2, '0');
  return {
    id: 300 + n,
    job_id: jobId,
    name: `Test Applicant ${digits}`,
    email: `applicant${digits}@example.test`,
    phone: `70001${digits}`,
    status: 'pending',
    applied_at: `2026-11-${String(20 - (n % 15)).padStart(2, '0')}T09:30:00+05:00`,
    message: `Message ${digits}`,
    cover_letter: `Cover letter ${digits}`,
    linkedin_url: null,
    portfolio_url: null,
    expected_salary: '1500',
    availability_date: '2026-12-15',
    cv_available: true,
    ...overrides,
  };
}

const LIST_KEYS = [
  'id',
  'title',
  'department',
  'location',
  'vacancies',
  'job_type',
  'is_published',
  'published_at',
  'start_date',
  'expired_date',
  'is_expired',
] as const;

export interface CareerRoutes {
  jobs: JobRecord[];
  applicants: ApplicantRecord[];
}

const STATUSES: readonly ApplicantStatusName[] = ['pending', 'reviewed', 'shortlisted', 'rejected', 'hired'];

/** One job as the list answers it: nine keys of the record and the number of its applicants. */
export function listItem(state: CareerRoutes, record: JobRecord) {
  return {
    ...Object.fromEntries(LIST_KEYS.map((key) => [key, record[key]])),
    applications_count: state.applicants.filter((a) => a.job_id === record.id).length,
  };
}

/** One job as the detail answers it. */
export function detailOf(state: CareerRoutes, record: JobRecord) {
  const mine = state.applicants.filter((a) => a.job_id === record.id);
  return {
    ...listItem(state, record),
    slug: record.slug,
    status: record.status,
    experience: record.experience,
    age: record.age,
    salary_from: record.salary_from,
    salary_to: record.salary_to,
    salary_visibility: record.salary_visibility,
    description: record.description,
    requirements: record.requirements,
    benefits: record.benefits,
    contact_email: record.contact_email,
    feed_post_id: record.feed_post_id,
    public_url: record.slug ? `https://portal.test/careers/${record.slug}` : null,
    applicants_by_status: Object.fromEntries(STATUSES.map((status) => [status, mine.filter((a) => a.status === status).length])),
    created_at: record.created_at,
    updated_at: record.updated_at,
  };
}

/** One applicant as the server (in this test) answers it: the real keys plus the two a real server never sends. */
export function applicantWire(record: ApplicantRecord) {
  const { job_id: _jobId, ...rest } = record;
  return { ...rest, ip_address: '203.0.113.7', cv_upload: 'stored-file-name.pdf' };
}

export const JOB_PAGE_SIZE = 15;

/**
 * Puts the careers routes on a fake server: the filtered, page-numbered job list, options, create, detail, edit, delete,
 * publish and unpublish (with their 409s), the cursor-paged applicants, and the status change. Each keeps to the API
 * reference. Returns the state, so a test can see what the server changed.
 */
export function installCareerRoutes(server: FakeServer, jobs: JobRecord[] = [], applicants: ApplicantRecord[] = []): CareerRoutes {
  const state: CareerRoutes = { jobs, applicants };
  const find = (request: FakeRequest) => state.jobs.find((j) => String(j.id) === request.params.id);
  const missingJob = () => notFound("We couldn't find that job.");

  server.get('/hr/careers', (request) => {
    const status = String(request.query.status ?? '');
    const department = String(request.query.department ?? '');
    const requested = Math.max(1, Number(request.query.page ?? 1));
    const matches = state.jobs.filter(
      (j) =>
        (status === '' ||
          (status === 'published' && j.is_published) ||
          (status === 'draft' && !j.is_published) ||
          (status === 'expired' && j.is_expired)) &&
        (department === '' || j.department === department),
    );
    const slice = matches.slice((requested - 1) * JOB_PAGE_SIZE, requested * JOB_PAGE_SIZE);
    return paged(slice.map((j) => listItem(state, j)), { page: requested, per_page: JOB_PAGE_SIZE, total: matches.length });
  });

  server.get('/hr/careers/options', ok(OPTIONS_BODY));

  server.post(
    '/hr/careers',
    (request) => {
      const body = request.body as Record<string, unknown>;
      const fields: Record<string, string[]> = {};
      if (!body.title) fields.title = ['The title field is required.'];
      if (String(body.title ?? '').toLowerCase() === 'taken title') fields.title = ['That title is already used.'];
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      const next = job(state.jobs.length + 40, {
        title: String(body.title),
        department: String(body.department),
        location: (body.location as string | undefined) ?? null,
        vacancies: (body.vacancies as number | undefined) ?? null,
        start_date: String(body.start_date),
        expired_date: String(body.expired_date),
        description: String(body.description),
        salary_visibility: body.salary_visibility as JobRecord['salary_visibility'],
        contact_email: (body.contact_email as string | undefined) ?? 'careers@example.test',
      });
      state.jobs.unshift(next);
      return created(detailOf(state, next));
    },
    { idempotency: 'required' },
  );

  server.get('/hr/careers/:id', (request) => {
    const found = find(request);
    return found ? ok(detailOf(state, found)) : missingJob();
  });

  server.patch(
    '/hr/careers/:id',
    (request) => {
      const found = find(request);
      if (!found) return missingJob();
      const body = request.body as Record<string, unknown>;
      if (!body.title) return validationFailed({ title: ['The title field is required.'] });
      Object.assign(found, body);
      return ok(detailOf(state, found));
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/hr/careers/:id',
    (request) => {
      const found = find(request);
      if (!found) return missingJob();
      state.jobs = state.jobs.filter((j) => j !== found);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.post(
    '/hr/careers/:id/publish',
    (request) => {
      const found = find(request);
      if (!found) return missingJob();
      if (found.is_published) return conflict('already_published', 'This job is already published.');
      found.is_published = true;
      found.published_at = '2026-11-23T10:00:00+05:00';
      found.feed_post_id = 900 + found.id;
      return ok(detailOf(state, found));
    },
    { idempotency: 'required' },
  );

  server.post(
    '/hr/careers/:id/unpublish',
    (request) => {
      const found = find(request);
      if (!found) return missingJob();
      if (!found.is_published) return conflict('not_published', 'This job is not published.');
      found.is_published = false;
      return ok(detailOf(state, found));
    },
    { idempotency: 'required' },
  );

  server.get('/hr/careers/:id/applicants', (request) => {
    const found = find(request);
    if (!found) return missingJob();
    const status = String(request.query.status ?? '');
    const limit = Number(request.query.limit ?? 25);
    const offset = Number(request.query.cursor ?? 0);
    const matches = state.applicants.filter((a) => a.job_id === found.id && (status === '' || a.status === status));
    const slice = matches.slice(offset, offset + limit);
    return page(slice.map(applicantWire), offset + limit < matches.length ? String(offset + limit) : null);
  });

  server.patch(
    '/hr/careers/:id/applicants/:applicationId',
    (request) => {
      const found = state.applicants.find(
        (a) => String(a.id) === request.params.applicationId && String(a.job_id) === request.params.id,
      );
      if (!found) return apiError('not_found', "We couldn't find that application.", 404);
      const status = (request.body as { status?: string } | null)?.status;
      if (!STATUSES.includes(status as ApplicantStatusName)) return validationFailed({ status: ['The selected status is invalid.'] });
      found.status = status as ApplicantStatusName;
      return ok(applicantWire(found));
    },
    { idempotency: 'required' },
  );

  return state;
}

/** Capabilities of the people who run Careers (Admin and the HR head of department hold the same ones). */
export const MANAGE_CAPS = ['career.access', 'career.manage', 'career.menu'];

/** A person who may open the module but not change anything. The server never grants this; the app still hides the writes. */
export const READ_ONLY_CAPS = ['career.access'];
