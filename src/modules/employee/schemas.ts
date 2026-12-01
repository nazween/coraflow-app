/**
 * Shapes and rules of the Employees module (wave D, section 5.1; the server side is `docs/coraflow-native/api-v1/employee.md`
 * in the portal repo).
 *
 *   - what the server sends, as zod schemas with the small parsers ("mappers") the api file uses: a list item, the detail,
 *     the pick lists, the answers of the check, avatar and password calls;
 *   - the form: `buildEmployeeFormSchema()` holds the rules the server also enforces (staff-ID pattern from the options
 *     answer, email, required fields, at least 13 years old), so a mistake is caught before a request is sent;
 *   - the request bodies: `buildCreateBody()` and `buildUpdateBody()` turn the form values into exactly the keys the
 *     server accepts for that person and that caller (a key outside the set is a 422 there).
 *
 * The server stays the authority: its 422 messages are put under the fields as they come.
 */
import { z } from 'zod';

import { isIsoDate, latestBirthDate, maldivesToday } from './dates';

// ---------------------------------------------------------------------------------------------------------
// What the server sends
// ---------------------------------------------------------------------------------------------------------

export const EMPLOYEE_STATUSES = ['Active', 'Inactive'] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

/** The staff-ID rule of the website, used until the options answer says what the server uses. */
export const DEFAULT_STAFF_ID_PATTERN = '/^(CCM0\\d{3}|TGI0\\d{3}|TP\\d{4})$/i';

const text = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);

export const employeeListItemSchema = z.object({
  id: z.coerce.number().int(),
  staff_id: z.string().catch(''),
  name: z.string().catch(''),
  position: text,
  department: text,
  avatar_url: text,
  status: z.enum(EMPLOYEE_STATUSES).catch('Active'),
  email_verified: flag,
  phone_verified: flag,
});
export type EmployeeListItem = z.infer<typeof employeeListItemSchema>;

const sectionsSchema = z
  .object({
    signin_methods: flag,
    permissions: flag,
    wifi: flag,
    city_ledger: flag,
  })
  .catch({ signin_methods: false, permissions: false, wifi: false, city_ledger: false });

export const employeeDetailSchema = employeeListItemSchema.extend({
  email: text,
  phone_number: text,
  gender: text,
  birth_date: text,
  join_date: text,
  passport_exp_date: text,
  work_permit_exp_date: text,
  id_no: text,
  passport_no: text,
  role: z.string().catch('Employee'),
  first_login: flag,
  flags: z.record(z.string(), z.union([z.boolean(), z.string(), z.null()])).catch({}),
  manageable: z.boolean().catch(true),
  sections: sectionsSchema,
});
export type EmployeeDetail = z.infer<typeof employeeDetailSchema>;

export const employeeOptionsSchema = z.object({
  departments: z.array(z.string()).catch([]),
  roles: z.array(z.string()).catch([]),
  statuses: z.array(z.string()).catch([...EMPLOYEE_STATUSES]),
  genders: z.array(z.string()).catch(['Male', 'Female']),
  flags: z.array(z.object({ key: z.string(), label: z.string() })).catch([]),
  staff_id_pattern: z.string().catch(DEFAULT_STAFF_ID_PATTERN),
});
export type EmployeeOptions = z.infer<typeof employeeOptionsSchema>;

export const checkAnswerSchema = z.object({
  staff_id_exists: flag,
  email_exists: flag,
  phone_exists: flag,
});
export type CheckAnswer = z.infer<typeof checkAnswerSchema>;

export const passwordResetAnswerSchema = z.object({
  mode: z.enum(['default', 'custom']).catch('default'),
  force_change: z.boolean().catch(true),
});
export type PasswordResetAnswer = z.infer<typeof passwordResetAnswerSchema>;

export const avatarAnswerSchema = z.object({ avatar_url: text });

/** A list from the server: items that cannot be read are left out instead of failing the whole page. */
export function parseEmployeeList(raw: unknown): EmployeeListItem[] {
  if (!Array.isArray(raw)) return [];
  const items: EmployeeListItem[] = [];
  for (const entry of raw) {
    const parsed = employeeListItemSchema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

/** The detail of one person. Throws when the answer has no usable id, which the screen shows as "Couldn't load". */
export function parseEmployeeDetail(raw: unknown): EmployeeDetail {
  return employeeDetailSchema.parse(raw);
}

export function parseEmployeeOptions(raw: unknown): EmployeeOptions {
  return employeeOptionsSchema.parse(raw ?? {});
}

export function parseCheckAnswer(raw: unknown): CheckAnswer {
  return checkAnswerSchema.parse(raw ?? {});
}

export function parsePasswordResetAnswer(raw: unknown): PasswordResetAnswer {
  return passwordResetAnswerSchema.parse(raw ?? {});
}

/**
 * The staff-ID rule as a JavaScript RegExp. The server sends a PHP pattern with delimiters and flags
 * (`/^(CCM0\d{3}|TGI0\d{3}|TP\d{4})$/i`); the delimiters go, and only the flags JavaScript shares are kept. A pattern that
 * cannot be read gives the website's own rule.
 */
export function staffIdRegex(pattern: string | null | undefined): RegExp {
  const build = (source: string): RegExp | null => {
    // A delimiter is a punctuation mark: PHP allows no letter, digit, blank or backslash there.
    const match = /^([^\w\s\\])([\s\S]*)\1([a-zA-Z]*)$/.exec(source.trim());
    if (!match) return null;
    const flags = [...new Set(match[3].split('').filter((letter) => 'ims'.includes(letter)))].join('');
    try {
      return new RegExp(match[2], flags);
    } catch {
      return null;
    }
  };
  return (pattern ? build(pattern) : null) ?? build(DEFAULT_STAFF_ID_PATTERN) ?? /^$/;
}

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

/** `hr`: Admin or the HR head of department. `hod`: a head of department, for their own department. */
export type EmployeeFormMode = 'hr' | 'hod';
export type EmployeeFormIntent = 'create' | 'edit';

export const MAX_TEXT = 255;
export const MAX_PHONE = 25;
export const MIN_AGE_YEARS = 13;

export const employeeFormSchemaShape = z.object({
  name: z.string(),
  staff_id: z.string(),
  email: z.string(),
  phone_number: z.string(),
  gender: z.string(),
  /** ISO date, or what was typed while it is unfinished. */
  birth_date: z.string(),
  join_date: z.string(),
  department: z.string(),
  position: z.string(),
  role: z.string(),
  status: z.string(),
  flags: z.record(z.string(), z.boolean()),
  id_no: z.string(),
  passport_no: z.string(),
  passport_exp_date: z.string(),
  work_permit_exp_date: z.string(),
});
export type EmployeeFormValues = z.infer<typeof employeeFormSchemaShape>;

/** The values of an empty form. */
export function emptyEmployeeFormValues(flagKeys: readonly string[] = []): EmployeeFormValues {
  return {
    name: '',
    staff_id: '',
    email: '',
    phone_number: '',
    gender: '',
    birth_date: '',
    join_date: '',
    department: '',
    position: '',
    role: 'Employee',
    status: 'Active',
    flags: Object.fromEntries(flagKeys.map((key) => [key, false])),
    id_no: '',
    passport_no: '',
    passport_exp_date: '',
    work_permit_exp_date: '',
  };
}

/** The form values of a person who is being edited. */
export function detailToFormValues(detail: EmployeeDetail, flagKeys: readonly string[] = []): EmployeeFormValues {
  return {
    name: detail.name,
    staff_id: detail.staff_id,
    email: detail.email ?? '',
    phone_number: detail.phone_number ?? '',
    gender: detail.gender ?? '',
    birth_date: detail.birth_date ?? '',
    join_date: detail.join_date ?? '',
    department: detail.department ?? '',
    position: detail.position ?? '',
    role: detail.role,
    status: detail.status,
    flags: Object.fromEntries(flagKeys.map((key) => [key, detail.flags[key] === true])),
    id_no: detail.id_no ?? '',
    passport_no: detail.passport_no ?? '',
    passport_exp_date: detail.passport_exp_date ?? '',
    work_permit_exp_date: detail.work_permit_exp_date ?? '',
  };
}

export interface EmployeeFormRules {
  mode: EmployeeFormMode;
  intent: EmployeeFormIntent;
  /**
   * Department, position, role, status and the permission switches (`employee.admin_fields` when editing; always for an
   * HR person who adds someone). Ignored in `hod` mode, which never has them: there only the position is asked for.
   */
  showAdminFields: boolean;
  /** From the options answer. */
  staffIdPattern?: string;
  /** The values the form started from (edit): a field that had a value cannot be emptied. */
  initial?: Partial<EmployeeFormValues>;
  /** The Maldives day, for tests. Default: today. */
  today?: string;
}

/** Which of the form's controls a person sees, for this mode, intent and capability. */
export function formFields(rules: Pick<EmployeeFormRules, 'mode' | 'intent' | 'showAdminFields'>) {
  const hod = rules.mode === 'hod';
  const create = rules.intent === 'create';
  return {
    staffId: create,
    documents: !create,
    position: hod || rules.showAdminFields,
    department: !hod && rules.showAdminFields,
    role: !hod && rules.showAdminFields,
    status: !hod && rules.showAdminFields,
    flags: !hod && rules.showAdminFields,
  };
}

export const MESSAGES = {
  name: 'Enter the full name.',
  nameLong: 'That name is too long.',
  staffId: "That staff ID doesn't look right. Check the letters and numbers.",
  staffIdRequired: 'Enter the staff ID.',
  email: 'Enter a valid email address, like name@example.com.',
  emailRequired: 'Enter an email address.',
  phone: 'Enter a phone number.',
  phoneLong: 'Use at most 25 characters.',
  gender: 'Choose male or female.',
  birthRequired: 'Enter the birth date as DD-MM-YYYY.',
  dateInvalid: 'Enter a real date as DD-MM-YYYY.',
  tooYoung: 'The person must be at least 13 years old.',
  joinRequired: 'Enter the join date as DD-MM-YYYY.',
  department: 'Choose a department.',
  position: 'Enter the position.',
  role: 'Choose a role.',
  status: 'Choose a status.',
  tooLong: 'That is too long.',
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The rules of the add and edit form. One schema type for every mode, so the form values keep one shape; what is asked
 * of a field depends on the mode, the intent and (when editing) what the person had before.
 */
export function buildEmployeeFormSchema(rules: EmployeeFormRules): z.ZodType<EmployeeFormValues, EmployeeFormValues> {
  const fields = formFields(rules);
  const today = rules.today ?? maldivesToday();
  const youngest = latestBirthDate(today, MIN_AGE_YEARS);
  const pattern = staffIdRegex(rules.staffIdPattern);
  const initial = rules.initial ?? {};
  const create = rules.intent === 'create';

  // When editing, a field the person already had stays required; one they never had may stay empty.
  const required = (key: keyof EmployeeFormValues): boolean => create || String(initial[key] ?? '').trim() !== '';

  return employeeFormSchemaShape.superRefine((values, context) => {
    const issue = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
    const name = values.name.trim();
    if (name === '') issue('name', MESSAGES.name);
    else if (name.length > MAX_TEXT) issue('name', MESSAGES.nameLong);

    if (fields.staffId) {
      const staffId = values.staff_id.trim();
      if (staffId === '') issue('staff_id', MESSAGES.staffIdRequired);
      else if (!pattern.test(staffId)) issue('staff_id', MESSAGES.staffId);
    }

    const email = values.email.trim();
    if (email === '') {
      if (required('email')) issue('email', MESSAGES.emailRequired);
    } else if (!EMAIL.test(email) || email.length > MAX_TEXT) issue('email', MESSAGES.email);

    const phone = values.phone_number.trim();
    if (phone === '') {
      if (required('phone_number')) issue('phone_number', MESSAGES.phone);
    } else if (phone.length > MAX_PHONE) issue('phone_number', MESSAGES.phoneLong);

    if (values.gender === '') {
      if (required('gender')) issue('gender', MESSAGES.gender);
    } else if (values.gender !== 'Male' && values.gender !== 'Female') issue('gender', MESSAGES.gender);

    if (values.birth_date === '') {
      if (required('birth_date')) issue('birth_date', MESSAGES.birthRequired);
    } else if (!isIsoDate(values.birth_date)) issue('birth_date', MESSAGES.dateInvalid);
    else if (values.birth_date > youngest) issue('birth_date', MESSAGES.tooYoung);

    if (values.join_date === '') {
      if (required('join_date')) issue('join_date', MESSAGES.joinRequired);
    } else if (!isIsoDate(values.join_date)) issue('join_date', MESSAGES.dateInvalid);

    if (fields.documents) {
      if (values.id_no.length > MAX_TEXT) issue('id_no', MESSAGES.tooLong);
      if (values.passport_no.length > MAX_TEXT) issue('passport_no', MESSAGES.tooLong);
      for (const key of ['passport_exp_date', 'work_permit_exp_date'] as const) {
        if (values[key] !== '' && !isIsoDate(values[key])) issue(key, MESSAGES.dateInvalid);
      }
    }

    // Department and position follow the same rule as the personal fields when HR edits: a legacy or shared account that
    // never had one can still be saved (an untouched empty value is not sent), but a value it had cannot be cleared.
    // A head of department always gives a position: the HOD PATCH needs it.
    if (fields.department && values.department.trim() === '' && required('department')) issue('department', MESSAGES.department);
    if (fields.position) {
      const position = values.position.trim();
      if (position === '') {
        if (rules.mode === 'hod' || required('position')) issue('position', MESSAGES.position);
      } else if (position.length > MAX_TEXT) issue('position', MESSAGES.tooLong);
    }
    if (fields.role && values.role.trim() === '') issue('role', MESSAGES.role);
    if (fields.status && !(EMPLOYEE_STATUSES as readonly string[]).includes(values.status)) issue('status', MESSAGES.status);
  }) as unknown as z.ZodType<EmployeeFormValues, EmployeeFormValues>;
}

// ---------------------------------------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------------------------------------

export type RequestBody = Record<string, unknown>;

/** The keys any caller with `employee.hr` (or `employee.hod`) may change. */
const PERSONAL_KEYS = [
  'name',
  'email',
  'phone_number',
  'gender',
  'birth_date',
  'join_date',
  'id_no',
  'passport_no',
  'passport_exp_date',
  'work_permit_exp_date',
] as const;

/** A form value ready to send: text is trimmed; an empty text is `null` (clears the field) when `clearable`. */
function clean(key: string, value: string): string {
  const trimmed = value.trim();
  if (key === 'email') return trimmed.toLowerCase();
  return trimmed;
}

const CLEARABLE = new Set(['gender', 'birth_date', 'id_no', 'passport_no', 'passport_exp_date', 'work_permit_exp_date']);

/**
 * The body of "add a person". HR sends everything the website's form has (department, position, role, status and the
 * switches); a head of department sends the personal fields and the position only (the server forces the rest).
 */
export function buildCreateBody(
  values: EmployeeFormValues,
  rules: { mode: EmployeeFormMode; flagKeys?: readonly string[] },
): RequestBody {
  const body: RequestBody = {
    name: clean('name', values.name),
    staff_id: values.staff_id.trim().toUpperCase(),
    email: clean('email', values.email),
    phone_number: clean('phone_number', values.phone_number),
    gender: values.gender,
    birth_date: values.birth_date,
    join_date: values.join_date,
    position: values.position.trim(),
  };
  if (rules.mode === 'hr') {
    body.department = values.department.trim();
    body.role = values.role;
    body.status = values.status;
    const keys = rules.flagKeys ?? Object.keys(values.flags);
    body.flags = Object.fromEntries(keys.map((key) => [key, values.flags[key] === true]));
  }
  return body;
}

/**
 * The body of "change a person": only what changed, so a key that was left out keeps its value on the server.
 *   - HR without `employee.admin_fields` sends the personal fields;
 *   - HR with it (`showAdminFields`) also sends department, position, role, status and the switches that were flipped;
 *   - a head of department sends the personal fields and always the position (the server refuses a change without it).
 * The staff ID is never sent. An empty result means nothing changed (an empty body is a 422), so the screen sends nothing.
 */
export function buildUpdateBody(
  initial: EmployeeFormValues,
  values: EmployeeFormValues,
  rules: { mode: EmployeeFormMode; showAdminFields: boolean },
): RequestBody {
  const body: RequestBody = {};
  for (const key of PERSONAL_KEYS) {
    const before = clean(key, initial[key]);
    const after = clean(key, values[key]);
    if (before === after) continue;
    body[key] = after === '' && CLEARABLE.has(key) ? null : after;
  }

  if (rules.mode === 'hod') {
    // Only worth sending with a change, but a change must carry it: nothing changed means nothing is sent.
    if (Object.keys(body).length > 0 || values.position.trim() !== initial.position.trim()) body.position = values.position.trim();
    return body;
  }

  if (rules.showAdminFields) {
    for (const key of ['department', 'position', 'role', 'status'] as const) {
      const before = initial[key].trim();
      const after = values[key].trim();
      if (before !== after) body[key] = after;
    }
    const flags: Record<string, boolean> = {};
    for (const key of Object.keys(values.flags)) {
      if ((initial.flags[key] ?? false) !== values.flags[key]) flags[key] = values.flags[key];
    }
    if (Object.keys(flags).length > 0) body.flags = flags;
  }
  return body;
}

/** The body of "reset password". `custom` fields only travel in custom mode. */
export interface PasswordResetInput {
  mode: 'default' | 'custom';
  new_password?: string;
  new_password_confirmation?: string;
  force_change?: boolean;
}

export function buildPasswordResetBody(input: PasswordResetInput): RequestBody {
  // `force_change` is only sent when the person chose it: the server's own default is "ask them to change it".
  const force = input.force_change === undefined ? {} : { force_change: input.force_change };
  if (input.mode === 'default') return { mode: 'default', ...force };
  return {
    mode: 'custom',
    new_password: input.new_password ?? '',
    new_password_confirmation: input.new_password_confirmation ?? '',
    force_change: input.force_change ?? true,
  };
}

export const MESSAGE_PASSWORD_SHORT = 'The password must be at least 8 characters.';
export const MESSAGE_PASSWORD_LONG = 'The password is too long.';
export const MESSAGE_PASSWORD_AGAIN = 'Type the password again.';
export const MESSAGE_PASSWORD_MISMATCH = 'The two passwords do not match.';

/**
 * The reset-password form. The custom fields (8 to 100 characters, typed twice) are only checked in `custom` mode, which
 * only the `sysadmin` account may use (`employee.password_custom`); the default mode needs no input.
 */
export const resetPasswordFormSchema = z
  .object({
    mode: z.enum(['default', 'custom']),
    new_password: z.string(),
    new_password_confirmation: z.string(),
    force_change: z.boolean(),
  })
  .superRefine((values, context) => {
    if (values.mode !== 'custom') return;
    const issue = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
    if (values.new_password.length < 8) issue('new_password', MESSAGE_PASSWORD_SHORT);
    else if (values.new_password.length > 100) issue('new_password', MESSAGE_PASSWORD_LONG);
    if (values.new_password_confirmation === '') issue('new_password_confirmation', MESSAGE_PASSWORD_AGAIN);
    else if (values.new_password !== values.new_password_confirmation) issue('new_password_confirmation', MESSAGE_PASSWORD_MISMATCH);
  });
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;

/**
 * Does the typed text equal the person's staff ID? Exactly: the same letters in the same case, ignoring only blanks at the
 * ends. (The server is more forgiving; the sheet that asks for the ID is deliberately not.)
 */
export function staffIdMatches(typed: string, staffId: string): boolean {
  const wanted = staffId.trim();
  return wanted !== '' && typed.trim() === wanted;
}
