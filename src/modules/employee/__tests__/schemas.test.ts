import {
  DEFAULT_STAFF_ID_PATTERN,
  MESSAGES,
  buildCreateBody,
  buildEmployeeFormSchema,
  buildPasswordResetBody,
  buildUpdateBody,
  detailToFormValues,
  emptyEmployeeFormValues,
  formFields,
  parseCheckAnswer,
  parseEmployeeDetail,
  parseEmployeeList,
  parseEmployeeOptions,
  parsePasswordResetAnswer,
  resetPasswordFormSchema,
  staffIdMatches,
  staffIdRegex,
  type EmployeeFormValues,
} from '../schemas';

const FLAG_KEYS = ['gatepass_approval', 'can_post_feed'];

function detailBody(overrides: Record<string, unknown> = {}) {
  return {
    id: 501,
    staff_id: 'TP9001',
    name: 'Test Person One',
    position: 'Test Clerk',
    department: 'Test Rooms',
    avatar_url: 'https://portal.test/assets/images/default.png',
    status: 'Active',
    email_verified: true,
    phone_verified: false,
    email: 'person.one@example.test',
    phone_number: '7000001',
    gender: 'Female',
    birth_date: '1990-04-05',
    join_date: '2020-01-02',
    passport_exp_date: '2027-01-01',
    work_permit_exp_date: null,
    id_no: 'A000001',
    passport_no: 'P000001',
    role: 'Employee',
    first_login: false,
    flags: { gatepass_approval: true, can_post_feed: false, audit_role: null },
    manageable: true,
    sections: { signin_methods: true, permissions: true, wifi: false, city_ledger: true },
    ...overrides,
  };
}

function values(overrides: Partial<EmployeeFormValues> = {}): EmployeeFormValues {
  return {
    ...emptyEmployeeFormValues(FLAG_KEYS),
    name: 'Test Person Two',
    staff_id: 'tp9002',
    email: 'Person.Two@Example.Test',
    phone_number: '7000002',
    gender: 'Male',
    birth_date: '1995-06-07',
    join_date: '2024-03-04',
    department: 'Test Rooms',
    position: 'Test Cook',
    role: 'Employee',
    status: 'Active',
    ...overrides,
  };
}

describe('the server mappers', () => {
  it('reads a list and leaves out what cannot be read', () => {
    const list = parseEmployeeList([detailBody(), { id: 'x' }, null, { id: '7', name: 'Test Person Three' }]);
    expect(list.map((person) => person.id)).toEqual([501, 7]);
    expect(list[0]).toEqual({
      id: 501,
      staff_id: 'TP9001',
      name: 'Test Person One',
      position: 'Test Clerk',
      department: 'Test Rooms',
      avatar_url: 'https://portal.test/assets/images/default.png',
      status: 'Active',
      email_verified: true,
      phone_verified: false,
    });
    // A person with missing fields still shows, with safe values.
    expect(list[1]).toMatchObject({ staff_id: '', position: null, status: 'Active', email_verified: false });
  });

  it('gives an empty list for an answer that is not a list', () => {
    expect(parseEmployeeList(null)).toEqual([]);
    expect(parseEmployeeList({ data: [] })).toEqual([]);
  });

  it('reads the detail with its flags and sections', () => {
    const detail = parseEmployeeDetail(detailBody());
    expect(detail).toMatchObject({
      id: 501,
      role: 'Employee',
      manageable: true,
      sections: { signin_methods: true, permissions: true, wifi: false, city_ledger: true },
      work_permit_exp_date: null,
    });
    expect(detail.flags).toEqual({ gatepass_approval: true, can_post_feed: false, audit_role: null });
  });

  it('keeps going when the sections or flags are missing', () => {
    const detail = parseEmployeeDetail(detailBody({ sections: undefined, flags: 'nope', manageable: undefined }));
    expect(detail.sections).toEqual({ signin_methods: false, permissions: false, wifi: false, city_ledger: false });
    expect(detail.flags).toEqual({});
    expect(detail.manageable).toBe(true);
  });

  it('refuses a detail with no id', () => {
    expect(() => parseEmployeeDetail({ name: 'Nobody' })).toThrow();
    expect(() => parseEmployeeDetail(null)).toThrow();
  });

  it('reads the options with safe defaults', () => {
    const options = parseEmployeeOptions({
      departments: ['Test Rooms', 'Test Kitchen'],
      roles: ['Admin', 'Employee'],
      flags: [{ key: 'can_post_feed', label: 'Can post to the feed' }, { nope: true }],
    });
    expect(options.departments).toEqual(['Test Rooms', 'Test Kitchen']);
    expect(options.statuses).toEqual(['Active', 'Inactive']);
    expect(options.genders).toEqual(['Male', 'Female']);
    // One bad entry makes the list unreadable rather than half-read: the form then offers no switches.
    expect(options.flags).toEqual([]);
    expect(options.staff_id_pattern).toBe(DEFAULT_STAFF_ID_PATTERN);
  });

  it('reads the small answers', () => {
    expect(parseCheckAnswer({ staff_id_exists: true })).toEqual({ staff_id_exists: true, email_exists: false, phone_exists: false });
    expect(parsePasswordResetAnswer({ mode: 'custom', force_change: false })).toEqual({ mode: 'custom', force_change: false });
    expect(parsePasswordResetAnswer({})).toEqual({ mode: 'default', force_change: true });
  });
});

describe('staffIdRegex', () => {
  it('turns the PHP pattern into a case-insensitive RegExp', () => {
    const regex = staffIdRegex('/^(CCM0\\d{3}|TGI0\\d{3}|TP\\d{4})$/i');
    expect(regex.test('TP9001')).toBe(true);
    expect(regex.test('tp9001')).toBe(true);
    expect(regex.test('CCM0123')).toBe(true);
    expect(regex.test('TEST0001')).toBe(false);
    expect(regex.test('TP90011')).toBe(false);
  });

  it('keeps the case rule of the pattern', () => {
    expect(staffIdRegex('/^AB\\d$/').test('ab1')).toBe(false);
    expect(staffIdRegex('#^AB\\d$#i').test('ab1')).toBe(true);
  });

  it('falls back to the website rule for a pattern it cannot read', () => {
    for (const bad of [undefined, null, '', 'not a pattern', '/(unclosed/i']) {
      const regex = staffIdRegex(bad);
      expect(regex.test('TP9001')).toBe(true);
      expect(regex.test('nonsense')).toBe(false);
    }
  });
});

describe('the form rules', () => {
  const today = '2026-11-23';
  const rules = { mode: 'hr', intent: 'create', showAdminFields: true, today } as const;

  function problems(schemaRules: Parameters<typeof buildEmployeeFormSchema>[0], input: EmployeeFormValues): Record<string, string> {
    const result = buildEmployeeFormSchema(schemaRules).safeParse(input);
    if (result.success) return {};
    return Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
  }

  it('accepts a complete new person', () => {
    expect(problems(rules, values())).toEqual({});
  });

  it('asks for every required field when adding', () => {
    const found = problems(rules, emptyEmployeeFormValues(FLAG_KEYS));
    expect(Object.keys(found).sort()).toEqual(
      ['birth_date', 'department', 'email', 'gender', 'join_date', 'name', 'phone_number', 'position', 'staff_id'].sort(),
    );
    expect(found.name).toBe(MESSAGES.name);
  });

  it('checks the staff ID against the pattern from the options answer', () => {
    expect(problems(rules, values({ staff_id: 'TEST0001' })).staff_id).toBe(MESSAGES.staffId);
    expect(problems({ ...rules, staffIdPattern: '/^TEST\\d{4}$/i' }, values({ staff_id: 'TEST0001' }))).toEqual({});
    expect(problems(rules, values({ staff_id: 'TP9002' }))).toEqual({});
  });

  it('checks the email', () => {
    expect(problems(rules, values({ email: 'not-an-email' })).email).toBe(MESSAGES.email);
    expect(problems(rules, values({ email: '  ok@example.test ' }))).toEqual({});
  });

  it('refuses a birth date less than 13 years ago, on the day itself and after', () => {
    expect(problems(rules, values({ birth_date: '2013-11-24' })).birth_date).toBe(MESSAGES.tooYoung);
    expect(problems(rules, values({ birth_date: '2030-01-01' })).birth_date).toBe(MESSAGES.tooYoung);
    expect(problems(rules, values({ birth_date: '2013-11-23' }))).toEqual({});
  });

  it('says what is wrong with a date that is unfinished or impossible', () => {
    expect(problems(rules, values({ birth_date: '12-0' })).birth_date).toBe(MESSAGES.dateInvalid);
    expect(problems(rules, values({ join_date: '31-02-2026' })).join_date).toBe(MESSAGES.dateInvalid);
  });

  it('limits the phone number to 25 characters', () => {
    expect(problems(rules, values({ phone_number: '1'.repeat(26) })).phone_number).toBe(MESSAGES.phoneLong);
  });

  it('does not ask for a staff ID or documents when editing, and shows no department rules without admin fields', () => {
    const edit = { mode: 'hr', intent: 'edit', showAdminFields: false, today, initial: values() } as const;
    const found = problems(edit, values({ staff_id: '', department: '', position: '', role: '' }));
    expect(found).toEqual({});
  });

  it('keeps a field required when editing if the person already had it', () => {
    const initial = values({ phone_number: '7000002' });
    const edit = { mode: 'hr', intent: 'edit', showAdminFields: false, today, initial } as const;
    expect(problems(edit, values({ phone_number: '' })).phone_number).toBe(MESSAGES.phone);
    // A person who never had a phone number may stay without one.
    const without = { ...edit, initial: values({ phone_number: '' }) } as const;
    expect(problems(without, values({ phone_number: '' }))).toEqual({});
  });

  it('lets an admin save a person who never had a department or position, but not clear one they had', () => {
    const initial = values({ department: '', position: '' });
    const edit = { mode: 'hr', intent: 'edit', showAdminFields: true, today, initial } as const;
    expect(problems(edit, values({ department: '', position: '', name: 'Test Person Renamed' }))).toEqual({});

    const had = { ...edit, initial: values() } as const;
    const cleared = problems(had, values({ department: '', position: '' }));
    expect(cleared.position).toBe(MESSAGES.position);
    expect(cleared.department).toBe(MESSAGES.department);
    // The length check still applies to a person who never had a position.
    expect(problems(edit, values({ department: '', position: 'x'.repeat(300) })).position).toBe(MESSAGES.tooLong);
  });

  it('always requires the position when a head of department edits', () => {
    const hodEdit = { mode: 'hod', intent: 'edit', showAdminFields: false, today, initial: values({ position: '' }) } as const;
    expect(problems(hodEdit, values({ position: '' }))).toEqual({ position: MESSAGES.position });
  });

  it('checks the document dates only when editing', () => {
    const edit = { mode: 'hr', intent: 'edit', showAdminFields: false, today, initial: values() } as const;
    expect(problems(edit, values({ passport_exp_date: '12-1' })).passport_exp_date).toBe(MESSAGES.dateInvalid);
    expect(problems(edit, values({ passport_exp_date: '2028-01-01', work_permit_exp_date: '' }))).toEqual({});
    expect(problems(rules, values({ passport_exp_date: '12-1' }))).toEqual({});
  });

  it('requires the position in hod mode and never asks for department, role or status', () => {
    const hod = { mode: 'hod', intent: 'create', showAdminFields: true, today } as const;
    const found = problems(hod, values({ department: '', role: '', status: '', position: '' }));
    expect(found).toEqual({ position: MESSAGES.position });
    expect(problems(hod, values({ department: '', role: '', status: '' }))).toEqual({});
  });

  it('says which controls each mode shows', () => {
    expect(formFields({ mode: 'hr', intent: 'create', showAdminFields: true })).toEqual({
      staffId: true,
      documents: false,
      position: true,
      department: true,
      role: true,
      status: true,
      flags: true,
    });
    expect(formFields({ mode: 'hr', intent: 'edit', showAdminFields: false })).toMatchObject({
      staffId: false,
      documents: true,
      position: false,
      department: false,
      role: false,
      status: false,
      flags: false,
    });
    expect(formFields({ mode: 'hod', intent: 'edit', showAdminFields: true })).toMatchObject({
      position: true,
      department: false,
      role: false,
      status: false,
      flags: false,
    });
  });
});

describe('the request bodies', () => {
  it('builds the HR add body with every key the server takes', () => {
    const body = buildCreateBody(values({ flags: { gatepass_approval: true, can_post_feed: false } }), {
      mode: 'hr',
      flagKeys: FLAG_KEYS,
    });
    expect(body).toEqual({
      name: 'Test Person Two',
      staff_id: 'TP9002',
      email: 'person.two@example.test',
      phone_number: '7000002',
      gender: 'Male',
      birth_date: '1995-06-07',
      join_date: '2024-03-04',
      position: 'Test Cook',
      department: 'Test Rooms',
      role: 'Employee',
      status: 'Active',
      flags: { gatepass_approval: true, can_post_feed: false },
    });
  });

  it('leaves department, role, status and flags out of a head of department add body', () => {
    const body = buildCreateBody(values(), { mode: 'hod' });
    expect(Object.keys(body).sort()).toEqual(
      ['birth_date', 'email', 'gender', 'join_date', 'name', 'phone_number', 'position', 'staff_id'].sort(),
    );
    expect(body.position).toBe('Test Cook');
  });

  const person = values({ id_no: 'A1', passport_no: 'P1', passport_exp_date: '2027-01-01' } as Partial<EmployeeFormValues>);

  it('sends only what changed, never the staff ID', () => {
    const body = buildUpdateBody(person, { ...person, name: 'Test Person Two Changed', staff_id: 'TP0000' }, { mode: 'hr', showAdminFields: false });
    expect(body).toEqual({ name: 'Test Person Two Changed' });
  });

  it('sends nothing when nothing changed', () => {
    expect(buildUpdateBody(person, { ...person }, { mode: 'hr', showAdminFields: true })).toEqual({});
    expect(buildUpdateBody(person, { ...person }, { mode: 'hod', showAdminFields: false })).toEqual({});
  });

  it('clears a date or a text with null, and trims and lowercases the email', () => {
    const body = buildUpdateBody(person, { ...person, passport_exp_date: '', id_no: '', email: ' New.Mail@Example.Test ' }, { mode: 'hr', showAdminFields: false });
    expect(body).toEqual({ passport_exp_date: null, id_no: null, email: 'new.mail@example.test' });
  });

  it('adds department, position, role, status and the flipped switches only with the admin fields', () => {
    const changed = {
      ...person,
      department: 'Test Kitchen',
      position: 'Test Chef',
      role: 'HOD',
      status: 'Inactive',
      flags: { gatepass_approval: true, can_post_feed: false },
    };
    const start = { ...person, flags: { gatepass_approval: false, can_post_feed: false } };
    expect(buildUpdateBody(start, changed, { mode: 'hr', showAdminFields: true })).toEqual({
      department: 'Test Kitchen',
      position: 'Test Chef',
      role: 'HOD',
      status: 'Inactive',
      flags: { gatepass_approval: true },
    });
    // Without the capability the same edit sends none of them.
    expect(buildUpdateBody(start, changed, { mode: 'hr', showAdminFields: false })).toEqual({});
  });

  it('always sends the position with a head of department change', () => {
    const body = buildUpdateBody(person, { ...person, phone_number: '7000099' }, { mode: 'hod', showAdminFields: false });
    expect(body).toEqual({ phone_number: '7000099', position: 'Test Cook' });
    const onlyPosition = buildUpdateBody(person, { ...person, position: 'Test Senior Cook' }, { mode: 'hod', showAdminFields: false });
    expect(onlyPosition).toEqual({ position: 'Test Senior Cook' });
  });

  it('turns a detail into form values with the switches the server offers', () => {
    const form = detailToFormValues(parseEmployeeDetail(detailBody()), FLAG_KEYS);
    expect(form).toMatchObject({ name: 'Test Person One', staff_id: 'TP9001', birth_date: '1990-04-05', work_permit_exp_date: '', role: 'Employee' });
    expect(form.flags).toEqual({ gatepass_approval: true, can_post_feed: false });
  });
});

describe('reset password', () => {
  it('builds the default body, with force_change only when it was chosen', () => {
    expect(buildPasswordResetBody({ mode: 'default' })).toEqual({ mode: 'default' });
    expect(buildPasswordResetBody({ mode: 'default', force_change: false })).toEqual({ mode: 'default', force_change: false });
  });

  it('builds the custom body', () => {
    expect(buildPasswordResetBody({ mode: 'custom', new_password: 'abcdefgh', new_password_confirmation: 'abcdefgh' })).toEqual({
      mode: 'custom',
      new_password: 'abcdefgh',
      new_password_confirmation: 'abcdefgh',
      force_change: true,
    });
  });

  it('checks the custom fields only in custom mode', () => {
    const base = { new_password: '', new_password_confirmation: '', force_change: true };
    expect(resetPasswordFormSchema.safeParse({ ...base, mode: 'default' }).success).toBe(true);
    expect(resetPasswordFormSchema.safeParse({ ...base, mode: 'custom' }).success).toBe(false);
    expect(resetPasswordFormSchema.safeParse({ ...base, mode: 'custom', new_password: 'abcdefgh', new_password_confirmation: 'abcdefgx' }).success).toBe(false);
    expect(resetPasswordFormSchema.safeParse({ ...base, mode: 'custom', new_password: 'abcdefgh', new_password_confirmation: 'abcdefgh' }).success).toBe(true);
  });
});

describe('staffIdMatches', () => {
  it('needs the same letters in the same case, ignoring blanks at the ends', () => {
    expect(staffIdMatches('TP9001', 'TP9001')).toBe(true);
    expect(staffIdMatches('  TP9001 ', 'TP9001')).toBe(true);
    expect(staffIdMatches('tp9001', 'TP9001')).toBe(false);
    expect(staffIdMatches('TP900', 'TP9001')).toBe(false);
    expect(staffIdMatches('', '')).toBe(false);
  });
});
