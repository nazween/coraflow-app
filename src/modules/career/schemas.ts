/**
 * Shapes and rules of the Careers module (wave D, section 5.3; the server side is `docs/coraflow-native/api-v1/career.md`
 * in the portal repo).
 *
 *   - what the server sends, as zod schemas with the small parsers ("mappers") the api file uses: a job row, the job
 *     detail, the pick lists, an applicant;
 *   - the job form: `buildJobFormSchema()` holds the rules the server also enforces (required title, department, pay
 *     visibility, dates, description; the expiry date on or after the start date; e-mail format), so a mistake is caught
 *     before a request is sent;
 *   - the request body: `buildJobBody()` turns the form values into exactly the keys the server accepts.
 *
 * Applicants are members of the public. The applicant schema lists the keys the app may hold and zod drops every other
 * key, so an IP address, a stored file name or a path can never reach a screen or the cache, even if a server sent one.
 */
import { z } from 'zod';

import { isIsoDate, maldivesToday } from './dates';

// ---------------------------------------------------------------------------------------------------------
// Words and values
// ---------------------------------------------------------------------------------------------------------

export const APPLICANT_STATUSES = ['pending', 'reviewed', 'shortlisted', 'rejected', 'hired'] as const;
export type ApplicantStatus = (typeof APPLICANT_STATUSES)[number];

export const APPLICANT_STATUS_LABELS: Record<ApplicantStatus, string> = {
  pending: 'Pending',
  reviewed: 'Reviewed',
  shortlisted: 'Shortlisted',
  rejected: 'Rejected',
  hired: 'Hired',
};

export const SALARY_VISIBILITIES = ['visible', 'hidden', 'negotiable'] as const;
export type SalaryVisibility = (typeof SALARY_VISIBILITIES)[number];

export const SALARY_VISIBILITY_LABELS: Record<SalaryVisibility, string> = {
  visible: 'Visible',
  hidden: 'Hidden',
  negotiable: 'Negotiable',
};

/** The `status` filter of the job list. `all` sends nothing. */
export const JOB_FILTERS = ['all', 'published', 'draft', 'expired'] as const;
export type JobFilter = (typeof JOB_FILTERS)[number];

export const JOB_FILTER_LABELS: Record<JobFilter, string> = {
  all: 'All',
  published: 'Published',
  draft: 'Draft',
  expired: 'Expired',
};

/** What the list's status pill says. An expired job is "Expired" whether or not it was published. */
export type JobState = 'published' | 'draft' | 'expired';

/** The longest text the server takes for the short fields. */
export const MAX_TEXT = 255;
/** The most vacancies the stepper offers. */
export const MAX_VACANCIES = 999;

// ---------------------------------------------------------------------------------------------------------
// What the server sends
// ---------------------------------------------------------------------------------------------------------

const text = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);
const count = z.coerce.number().int().min(0).catch(0);

/** A row id. Ids start at 1, so a missing or empty id (which coerces to 0) fails and the row is left out. */
const rowId = z.coerce.number().int().positive();

export const jobListItemSchema = z.object({
  id: rowId,
  title: z.string().catch(''),
  department: text,
  location: text,
  vacancies: z.coerce.number().int().min(1).nullable().catch(null),
  job_type: text,
  is_published: flag,
  published_at: text,
  start_date: text,
  expired_date: text,
  is_expired: flag,
  applications_count: count,
});
export type JobListItem = z.infer<typeof jobListItemSchema>;

/** Every status key is always present; a key the server leaves out counts as none. */
const byStatusSchema = z
  .object({
    pending: count,
    reviewed: count,
    shortlisted: count,
    rejected: count,
    hired: count,
  })
  .catch({ pending: 0, reviewed: 0, shortlisted: 0, rejected: 0, hired: 0 });
export type ApplicantsByStatus = z.infer<typeof byStatusSchema>;

export const jobDetailSchema = jobListItemSchema.extend({
  slug: text,
  status: text,
  experience: text,
  age: text,
  salary_from: text,
  salary_to: text,
  salary_visibility: z.enum(SALARY_VISIBILITIES).catch('visible'),
  description: z.string().nullable().catch(''),
  requirements: text,
  benefits: text,
  contact_email: text,
  feed_post_id: z.coerce.number().int().nullable().catch(null),
  public_url: text,
  applicants_by_status: byStatusSchema,
  created_at: text,
  updated_at: text,
});
export type JobDetail = z.infer<typeof jobDetailSchema>;

export const jobOptionsSchema = z.object({
  departments: z.array(z.string()).catch([]),
  salary_visibility: z.array(z.string()).catch([...SALARY_VISIBILITIES]),
  applicant_statuses: z.array(z.string()).catch([...APPLICANT_STATUSES]),
});
export type JobOptions = z.infer<typeof jobOptionsSchema>;

/** The file types the public application form takes for a CV. */
export const CV_TYPES = ['pdf', 'doc', 'docx'] as const;
export type CvType = (typeof CV_TYPES)[number];

/**
 * One applicant, with the keys the screens use and no others. `.strip()` is zod's default for an object, and it is what
 * keeps `ip_address`, a stored file name or a path out: the schema never names them.
 */
export const applicantSchema = z.object({
  id: rowId,
  name: z.string().catch(''),
  email: text,
  phone: text,
  status: z.enum(APPLICANT_STATUSES).catch('pending'),
  applied_at: text,
  message: text,
  cover_letter: text,
  linkedin_url: text,
  portfolio_url: text,
  expected_salary: text,
  availability_date: text,
  cv_available: flag,
  /**
   * The CV's file type (its extension only, never the stored file name), or null when the server does not say. The app
   * then treats the CV as a PDF.
   */
  cv_type: z
    .preprocess((value) => (typeof value === 'string' ? value.trim().toLowerCase() : value), z.enum(CV_TYPES).nullable())
    .catch(null),
});
export type Applicant = z.infer<typeof applicantSchema>;

/** A list from the server: items that cannot be read are left out instead of failing the whole page. */
function parseList<T>(schema: z.ZodType<T>, raw: unknown): T[] {
  if (!Array.isArray(raw)) return [];
  const items: T[] = [];
  for (const entry of raw) {
    const parsed = schema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

export function parseJobList(raw: unknown): JobListItem[] {
  return parseList(jobListItemSchema, raw);
}

/** The detail of one job. Throws when the answer has no usable id, which the screen shows as "Couldn't load". */
export function parseJobDetail(raw: unknown): JobDetail {
  return jobDetailSchema.parse(raw);
}

export function parseJobOptions(raw: unknown): JobOptions {
  return jobOptionsSchema.parse(raw ?? {});
}

export function parseApplicantList(raw: unknown): Applicant[] {
  return parseList(applicantSchema, raw);
}

/** One applicant, as the status change answers it. Throws when the answer has no usable id. */
export function parseApplicant(raw: unknown): Applicant {
  return applicantSchema.parse(raw);
}

// ---------------------------------------------------------------------------------------------------------
// Small facts about a job
// ---------------------------------------------------------------------------------------------------------

/** The state the list's pill shows: an expired job says "Expired" first, then Published, else Draft. */
export function jobStateOf(job: Pick<JobListItem, 'is_expired' | 'is_published'>): JobState {
  if (job.is_expired) return 'expired';
  return job.is_published ? 'published' : 'draft';
}

/** "Front Office · Main building", or just the department when the job has no location. */
export function jobSubtitle(job: Pick<JobListItem, 'department' | 'location'>): string {
  return [job.department, job.location]
    .map((part) => (part ?? '').trim())
    .filter((part) => part !== '')
    .join(' · ');
}

/**
 * The pay as HR reads it on the job screen: the range that was entered (HR always sees it) and a note on what applicants
 * see. The pay is free text ("MVR 5,000"), so it is shown as typed.
 */
export function payLine(job: Pick<JobDetail, 'salary_from' | 'salary_to' | 'salary_visibility'>): { value: string; note: string } {
  const from = (job.salary_from ?? '').trim();
  const to = (job.salary_to ?? '').trim();
  let value = 'Not set';
  if (from !== '' && to !== '') value = `${from} – ${to}`;
  else if (from !== '') value = `From ${from}`;
  else if (to !== '') value = `Up to ${to}`;
  const note =
    job.salary_visibility === 'hidden'
      ? 'Hidden from applicants'
      : job.salary_visibility === 'negotiable'
        ? 'Applicants see "Negotiable"'
        : 'Shown to applicants';
  return { value, note };
}

/** "1 applicant", "3 applicants". */
export function applicantCountLabel(total: number): string {
  return total === 1 ? '1 applicant' : `${total} applicants`;
}

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

export type JobFormIntent = 'create' | 'edit';

export const jobFormShape = z.object({
  title: z.string(),
  department: z.string(),
  location: z.string(),
  /** A whole number of at least 1, or null for "not said" (an old job with words in the column). */
  vacancies: z.number().nullable(),
  job_type: z.string(),
  experience: z.string(),
  age: z.string(),
  salary_from: z.string(),
  salary_to: z.string(),
  /** One of SALARY_VISIBILITIES; empty is refused. */
  salary_visibility: z.string(),
  /** ISO date, or what was typed while it is unfinished. */
  start_date: z.string(),
  expired_date: z.string(),
  description: z.string(),
  requirements: z.string(),
  benefits: z.string(),
  contact_email: z.string(),
});
export type JobFormValues = z.infer<typeof jobFormShape>;

/** The names of the form's fields, so that a 422 can be mapped on to them. */
export const JOB_FORM_FIELDS = Object.keys(jobFormShape.shape) as (keyof JobFormValues)[];

/** The values of a new job's form. The pay is shown (the website's first choice) and the job starts today. */
export function emptyJobFormValues(today: string = maldivesToday()): JobFormValues {
  return {
    title: '',
    department: '',
    location: '',
    vacancies: 1,
    job_type: '',
    experience: '',
    age: '',
    salary_from: '',
    salary_to: '',
    salary_visibility: 'visible',
    start_date: today,
    expired_date: '',
    description: '',
    requirements: '',
    benefits: '',
    contact_email: '',
  };
}

/** The form values of a job that is being edited. An absent date or text becomes an empty field. */
export function detailToJobFormValues(detail: JobDetail): JobFormValues {
  const date = (value: string | null) => (value !== null && isIsoDate(value) ? value : '');
  return {
    title: detail.title,
    department: detail.department ?? '',
    location: detail.location ?? '',
    vacancies: detail.vacancies,
    job_type: detail.job_type ?? '',
    experience: detail.experience ?? '',
    age: detail.age ?? '',
    salary_from: detail.salary_from ?? '',
    salary_to: detail.salary_to ?? '',
    salary_visibility: detail.salary_visibility,
    start_date: date(detail.start_date),
    expired_date: date(detail.expired_date),
    description: detail.description ?? '',
    requirements: detail.requirements ?? '',
    benefits: detail.benefits ?? '',
    contact_email: detail.contact_email ?? '',
  };
}

export const MESSAGES = {
  title: 'Enter the job title.',
  titleLong: 'That title is too long.',
  department: 'Choose a department.',
  tooLong: 'That is too long.',
  vacancies: 'Vacancies must be a whole number, at least 1.',
  salaryVisibility: 'Choose how the pay is shown.',
  startRequired: 'Enter the start date as DD-MM-YYYY.',
  expiryRequired: 'Enter the expiry date as DD-MM-YYYY.',
  dateInvalid: 'Enter a real date as DD-MM-YYYY.',
  expiryBeforeStart: "The expiry date can't be before the start date.",
  description: 'Describe the job.',
  email: 'Enter a valid email address, like name@example.com.',
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SHORT_FIELDS = ['location', 'job_type', 'experience', 'age', 'salary_from', 'salary_to'] as const;

/** The rules of the new and edit form. The server stays the authority: its 422 messages are put under the fields as they come. */
export function buildJobFormSchema(): z.ZodType<JobFormValues, JobFormValues> {
  return jobFormShape.superRefine((values, context) => {
    const issue = (path: keyof JobFormValues, message: string) => context.addIssue({ code: 'custom', path: [path], message });

    const title = values.title.trim();
    if (title === '') issue('title', MESSAGES.title);
    else if (title.length > MAX_TEXT) issue('title', MESSAGES.titleLong);

    const department = values.department.trim();
    if (department === '') issue('department', MESSAGES.department);
    else if (department.length > MAX_TEXT) issue('department', MESSAGES.tooLong);

    for (const key of SHORT_FIELDS) {
      if (values[key].trim().length > MAX_TEXT) issue(key, MESSAGES.tooLong);
    }

    if (values.vacancies !== null && (!Number.isInteger(values.vacancies) || values.vacancies < 1)) {
      issue('vacancies', MESSAGES.vacancies);
    }

    if (!(SALARY_VISIBILITIES as readonly string[]).includes(values.salary_visibility)) {
      issue('salary_visibility', MESSAGES.salaryVisibility);
    }

    const startValid = isIsoDate(values.start_date);
    if (values.start_date === '') issue('start_date', MESSAGES.startRequired);
    else if (!startValid) issue('start_date', MESSAGES.dateInvalid);

    const expiryValid = isIsoDate(values.expired_date);
    if (values.expired_date === '') issue('expired_date', MESSAGES.expiryRequired);
    else if (!expiryValid) issue('expired_date', MESSAGES.dateInvalid);
    else if (startValid && values.expired_date < values.start_date) issue('expired_date', MESSAGES.expiryBeforeStart);

    if (values.description.trim() === '') issue('description', MESSAGES.description);

    const email = values.contact_email.trim();
    if (email !== '' && (!EMAIL.test(email) || email.length > MAX_TEXT)) issue('contact_email', MESSAGES.email);
  }) as unknown as z.ZodType<JobFormValues, JobFormValues>;
}

// ---------------------------------------------------------------------------------------------------------
// Request body
// ---------------------------------------------------------------------------------------------------------

export type JobBody = Record<string, unknown>;

/**
 * The body of "new job" and "edit job", under the v1 names. The required fields are always sent. A text the person left
 * empty is left out when adding, and sent as `null` when editing, so that clearing a field on a saved job works. The one
 * exception is the contact e-mail: the server keeps the address it has when this is empty (the column cannot be empty),
 * so an empty one is never sent. Vacancies are sent only when there is a number.
 */
export function buildJobBody(values: JobFormValues, intent: JobFormIntent): JobBody {
  const body: JobBody = {
    title: values.title.trim(),
    department: values.department.trim(),
    salary_visibility: values.salary_visibility,
    start_date: values.start_date,
    expired_date: values.expired_date,
    description: values.description.trim(),
  };
  if (values.vacancies !== null) body.vacancies = values.vacancies;

  const optional = ['location', 'job_type', 'experience', 'age', 'salary_from', 'salary_to', 'requirements', 'benefits'] as const;
  for (const key of optional) {
    const value = values[key].trim();
    if (value !== '') body[key] = value;
    else if (intent === 'edit') body[key] = null;
  }

  const email = values.contact_email.trim();
  if (email !== '') body.contact_email = email;
  return body;
}
