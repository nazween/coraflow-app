import {
  APPLICANT_STATUSES,
  MESSAGES,
  applicantCountLabel,
  buildJobBody,
  buildJobFormSchema,
  detailToJobFormValues,
  emptyJobFormValues,
  jobStateOf,
  jobSubtitle,
  parseApplicant,
  parseApplicantList,
  parseJobDetail,
  parseJobList,
  parseJobOptions,
  payLine,
  type JobFormValues,
} from '../schemas';
import { applicant, applicantWire, detailOf, job } from '../testing/fixtures';

const state = { jobs: [], applicants: [] };

describe('the job list mapper', () => {
  it('reads the keys of a list row', () => {
    const [row] = parseJobList([{ ...detailOf(state, job(1)), applications_count: 3 }]);
    expect(row).toMatchObject({
      id: 101,
      title: 'Test Job 01',
      department: 'Test Kitchen',
      location: 'Test Site',
      vacancies: 2,
      job_type: 'Full time',
      is_published: false,
      is_expired: false,
      applications_count: 3,
    });
  });

  it('turns numbers sent as text into numbers and a missing count into none', () => {
    const [row] = parseJobList([{ id: '12', title: 'Test Job', vacancies: '4' }]);
    expect(row.id).toBe(12);
    expect(row.vacancies).toBe(4);
    expect(row.applications_count).toBe(0);
    expect(row.department).toBeNull();
  });

  it('keeps vacancies empty when the column held words', () => {
    expect(parseJobList([{ id: 1, title: 'A', vacancies: null }])[0].vacancies).toBeNull();
    expect(parseJobList([{ id: 1, title: 'A', vacancies: 'several' }])[0].vacancies).toBeNull();
  });

  it('leaves out a row it cannot read instead of failing the page', () => {
    expect(parseJobList([{ id: 1, title: 'A' }, { title: 'no id' }, 'nonsense', null])).toHaveLength(1);
    expect(parseJobList('nope')).toEqual([]);
    expect(parseJobList(null)).toEqual([]);
  });
});

describe('the job detail mapper', () => {
  it('reads every field, the public link and the counts per status', () => {
    const record = job(2, { is_published: true, benefits: 'Test meals' });
    const detail = parseJobDetail(detailOf({ jobs: [], applicants: [applicant(1, record.id, { status: 'hired' })] }, record));
    expect(detail).toMatchObject({
      id: 102,
      slug: 'test-job-02',
      salary_visibility: 'visible',
      requirements: 'Requirements of test job 02.',
      benefits: 'Test meals',
      contact_email: 'careers@example.test',
      public_url: 'https://portal.test/careers/test-job-02',
      applications_count: 1,
    });
    expect(detail.applicants_by_status).toEqual({ pending: 0, reviewed: 0, shortlisted: 0, rejected: 0, hired: 1 });
  });

  it('fills a missing status count with none and an unknown visibility with visible', () => {
    const detail = parseJobDetail({ id: 5, title: 'A', applicants_by_status: { pending: 2 }, salary_visibility: 'secret' });
    expect(detail.applicants_by_status).toEqual({ pending: 2, reviewed: 0, shortlisted: 0, rejected: 0, hired: 0 });
    expect(detail.salary_visibility).toBe('visible');
  });

  it('refuses an answer without a usable id', () => {
    expect(() => parseJobDetail({ title: 'no id' })).toThrow();
    expect(() => parseJobDetail(null)).toThrow();
  });
});

describe('the pick lists mapper', () => {
  it('reads the departments and falls back to the known values', () => {
    expect(parseJobOptions({ departments: ['A', 'B'] }).departments).toEqual(['A', 'B']);
    expect(parseJobOptions(undefined)).toEqual({
      departments: [],
      salary_visibility: ['visible', 'hidden', 'negotiable'],
      applicant_statuses: [...APPLICANT_STATUSES],
    });
  });
});

describe('the applicant mapper', () => {
  it('reads what the screens use', () => {
    const parsed = parseApplicant(applicantWire(applicant(1, 101, { linkedin_url: 'linkedin.com/in/test-applicant' })));
    expect(parsed).toMatchObject({
      id: 301,
      name: 'Test Applicant 01',
      email: 'applicant01@example.test',
      status: 'pending',
      cv_available: true,
      linkedin_url: 'linkedin.com/in/test-applicant',
      availability_date: '2026-12-15',
    });
  });

  it('never carries an IP address or a stored file name, even when a server sends them', () => {
    const wire = applicantWire(applicant(1, 101));
    expect(wire.ip_address).toBeTruthy();
    expect(wire.cv_upload).toBeTruthy();
    const parsed = parseApplicant(wire);
    expect(Object.keys(parsed)).not.toContain('ip_address');
    expect(Object.keys(parsed)).not.toContain('cv_upload');
    const text = JSON.stringify(parseApplicantList([wire, { ...wire, id: 999, ip: '198.51.100.4' }]));
    expect(text).not.toContain('203.0.113');
    expect(text).not.toContain('198.51.100');
    expect(text).not.toContain('stored-file-name');
    expect(text).not.toMatch(/ip_address|"ip"/i);
  });

  it('turns an unknown status into pending', () => {
    expect(parseApplicant({ id: 1, name: 'A', status: 'interviewing' }).status).toBe('pending');
  });

  it('reads cv_available as a plain yes or no', () => {
    expect(parseApplicant({ id: 1, name: 'A' }).cv_available).toBe(false);
    expect(parseApplicant({ id: 1, name: 'A', cv_available: true }).cv_available).toBe(true);
  });

  it('reads the CV file type as an extension only, and null when it is missing or unknown', () => {
    expect(parseApplicant({ id: 1, name: 'A', cv_type: 'docx' }).cv_type).toBe('docx');
    expect(parseApplicant({ id: 1, name: 'A', cv_type: 'DOC' }).cv_type).toBe('doc');
    expect(parseApplicant({ id: 1, name: 'A', cv_type: 'pdf' }).cv_type).toBe('pdf');
    expect(parseApplicant({ id: 1, name: 'A' }).cv_type).toBeNull();
    expect(parseApplicant({ id: 1, name: 'A', cv_type: null }).cv_type).toBeNull();
    expect(parseApplicant({ id: 1, name: 'A', cv_type: 'stored-file-name.pdf' }).cv_type).toBeNull();
    expect(parseApplicant({ id: 1, name: 'A', cv_type: 'exe' }).cv_type).toBeNull();
  });

  it('leaves out a row whose id is missing, empty or not above zero', () => {
    const rows = parseApplicantList([{ id: null, name: 'A' }, { id: '', name: 'B' }, { id: 0, name: 'C' }, { id: 5, name: 'D' }]);
    expect(rows.map((row) => row.id)).toEqual([5]);
    expect(parseJobList([{ id: null, title: 'A' }, { id: '', title: 'B' }, { id: 7, title: 'C' }]).map((row) => row.id)).toEqual([7]);
  });
});

describe('small facts about a job', () => {
  it('says Expired first, then Published, else Draft', () => {
    expect(jobStateOf({ is_expired: true, is_published: true })).toBe('expired');
    expect(jobStateOf({ is_expired: true, is_published: false })).toBe('expired');
    expect(jobStateOf({ is_expired: false, is_published: true })).toBe('published');
    expect(jobStateOf({ is_expired: false, is_published: false })).toBe('draft');
  });

  it('writes "department · location", or the department alone', () => {
    expect(jobSubtitle({ department: 'Front Office', location: 'Main building' })).toBe('Front Office · Main building');
    expect(jobSubtitle({ department: 'Front Office', location: null })).toBe('Front Office');
    expect(jobSubtitle({ department: null, location: '  ' })).toBe('');
  });

  it('counts applicants in words', () => {
    expect(applicantCountLabel(0)).toBe('0 applicants');
    expect(applicantCountLabel(1)).toBe('1 applicant');
    expect(applicantCountLabel(7)).toBe('7 applicants');
  });

  it('shows the pay as typed with a note on what applicants see', () => {
    const base = { salary_from: '1000', salary_to: '2000' };
    expect(payLine({ ...base, salary_visibility: 'visible' })).toEqual({ value: '1000 – 2000', note: 'Shown to applicants' });
    expect(payLine({ ...base, salary_visibility: 'hidden' }).note).toBe('Hidden from applicants');
    expect(payLine({ ...base, salary_visibility: 'negotiable' }).note).toBe('Applicants see "Negotiable"');
    expect(payLine({ salary_from: '1000', salary_to: null, salary_visibility: 'visible' }).value).toBe('From 1000');
    expect(payLine({ salary_from: null, salary_to: '2000', salary_visibility: 'visible' }).value).toBe('Up to 2000');
    expect(payLine({ salary_from: null, salary_to: ' ', salary_visibility: 'visible' }).value).toBe('Not set');
  });
});

describe('the job form rules', () => {
  const schema = buildJobFormSchema();
  const valid: JobFormValues = {
    ...emptyJobFormValues('2026-11-23'),
    title: 'Test Job',
    department: 'Test Kitchen',
    expired_date: '2026-12-31',
    description: 'Test description.',
  };

  function messages(values: JobFormValues): Record<string, string> {
    const result = schema.safeParse(values);
    if (result.success) return {};
    return Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
  }

  it('accepts a complete form', () => {
    expect(schema.safeParse(valid).success).toBe(true);
  });

  it('starts a new job with the pay shown and today as the start date', () => {
    expect(emptyJobFormValues('2026-11-23')).toMatchObject({ salary_visibility: 'visible', start_date: '2026-11-23', vacancies: 1, expired_date: '' });
  });

  it('requires the title, the department, the dates and the description', () => {
    expect(messages({ ...emptyJobFormValues(''), salary_visibility: 'visible' })).toEqual({
      title: MESSAGES.title,
      department: MESSAGES.department,
      start_date: MESSAGES.startRequired,
      expired_date: MESSAGES.expiryRequired,
      description: MESSAGES.description,
    });
  });

  it('treats a title or description of spaces as empty', () => {
    const found = messages({ ...valid, title: '   ', description: ' \n ' });
    expect(found.title).toBe(MESSAGES.title);
    expect(found.description).toBe(MESSAGES.description);
  });

  it('requires a salary visibility that the server knows', () => {
    expect(messages({ ...valid, salary_visibility: '' }).salary_visibility).toBe(MESSAGES.salaryVisibility);
    expect(messages({ ...valid, salary_visibility: 'secret' }).salary_visibility).toBe(MESSAGES.salaryVisibility);
    for (const ok of ['visible', 'hidden', 'negotiable']) expect(messages({ ...valid, salary_visibility: ok })).toEqual({});
  });

  it('refuses an expiry date before the start date and accepts the same day', () => {
    expect(messages({ ...valid, start_date: '2026-12-01', expired_date: '2026-11-30' }).expired_date).toBe(MESSAGES.expiryBeforeStart);
    expect(messages({ ...valid, start_date: '2026-12-01', expired_date: '2026-12-01' })).toEqual({});
    expect(messages({ ...valid, start_date: '2026-12-01', expired_date: '2027-01-01' })).toEqual({});
  });

  it('names an unfinished or impossible date', () => {
    expect(messages({ ...valid, start_date: '23-11' }).start_date).toBe(MESSAGES.dateInvalid);
    expect(messages({ ...valid, expired_date: '31-02-2026' }).expired_date).toBe(MESSAGES.dateInvalid);
  });

  it('checks the e-mail address when there is one, and lets it be empty', () => {
    expect(messages({ ...valid, contact_email: '' })).toEqual({});
    expect(messages({ ...valid, contact_email: '  ' })).toEqual({});
    expect(messages({ ...valid, contact_email: 'careers@example.test' })).toEqual({});
    expect(messages({ ...valid, contact_email: 'careers@' }).contact_email).toBe(MESSAGES.email);
    expect(messages({ ...valid, contact_email: 'not an email' }).contact_email).toBe(MESSAGES.email);
  });

  it('refuses vacancies below one and text over 255 characters', () => {
    expect(messages({ ...valid, vacancies: 0 }).vacancies).toBe(MESSAGES.vacancies);
    expect(messages({ ...valid, vacancies: 1.5 }).vacancies).toBe(MESSAGES.vacancies);
    expect(messages({ ...valid, vacancies: null })).toEqual({});
    expect(messages({ ...valid, title: 'x'.repeat(256) }).title).toBe(MESSAGES.titleLong);
    expect(messages({ ...valid, location: 'x'.repeat(256) }).location).toBe(MESSAGES.tooLong);
  });
});

describe('the request body', () => {
  const values: JobFormValues = {
    ...emptyJobFormValues('2026-11-23'),
    title: '  Test Job ',
    department: 'Test Kitchen',
    location: ' Test Site ',
    vacancies: 3,
    expired_date: '2026-12-31',
    description: ' Test description. ',
  };

  it('sends the required fields and what was filled in, under the v1 names, when adding', () => {
    expect(buildJobBody(values, 'create')).toEqual({
      title: 'Test Job',
      department: 'Test Kitchen',
      location: 'Test Site',
      vacancies: 3,
      salary_visibility: 'visible',
      start_date: '2026-11-23',
      expired_date: '2026-12-31',
      description: 'Test description.',
    });
  });

  it('clears an emptied optional field with null when editing, but never sends an empty contact e-mail', () => {
    const body = buildJobBody({ ...values, location: '', requirements: '', contact_email: '' }, 'edit');
    expect(body).toMatchObject({ location: null, requirements: null, benefits: null, job_type: null });
    expect(body).not.toHaveProperty('contact_email');
    expect(buildJobBody({ ...values, contact_email: ' careers@example.test ' }, 'edit')).toMatchObject({ contact_email: 'careers@example.test' });
  });

  it('leaves vacancies out when there is no number', () => {
    expect(buildJobBody({ ...values, vacancies: null }, 'edit')).not.toHaveProperty('vacancies');
  });

  it('never uses the website field names', () => {
    const keys = Object.keys(buildJobBody(values, 'edit'));
    for (const name of ['job_title', 'job_location', 'no_of_vacancies']) expect(keys).not.toContain(name);
  });

  it('round-trips a saved job back into the form, with empty fields for what it lacks', () => {
    const detail = parseJobDetail(detailOf(state, job(3, { benefits: null, vacancies: null, expired_date: '2026-12-31' })));
    const form = detailToJobFormValues(detail);
    expect(form).toMatchObject({ title: 'Test Job 03', department: 'Test Kitchen', vacancies: null, benefits: '', expired_date: '2026-12-31' });
    expect(buildJobFormSchema().safeParse(form).success).toBe(true);
  });
});
