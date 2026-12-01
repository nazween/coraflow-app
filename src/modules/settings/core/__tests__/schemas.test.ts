import {
  BRANDING_RULES,
  CALENDAR_KEYS,
  RECIPIENTS_MAX,
  SECURITY_RULES,
  brandingBody,
  brandingFormSchema,
  brandingSchema,
  brandingToForm,
  calendarBody,
  calendarSchema,
  calendarShown,
  gatePassBody,
  gatePassSchema,
  mobileMenuSchema,
  overviewSchema,
  rangeSentence,
  scraperFieldProblem,
  scraperSchema,
  securityBody,
  securityFormSchema,
  securitySchema,
  securityToForm,
  whatsappStatusSchema,
  withMenuItem,
  type BrandingFormValues,
  type Calendar,
  type SecurityFormValues,
} from '../schemas';

const overview = {
  general: { departments: 14 },
  calendar: { shown: 4, total: 5 },
  branding: { default_pagination: 15, city_ledger_credit_limit: 500 },
  notifications: { email_enabled: true, whatsapp_enabled: true },
  email_authentication: { visible: true, host: 'smtp.example.test', encryption: 'tls' },
  feed: { enabled_sources: ['tripadvisor'] },
  scraper: { sources_enabled: 3, last_run: null },
  permissions: { people: 268 },
  security: { session_timeout: 120, otp_expiry_minutes: 5 },
  gate_pass: { purchasing: 3, finance: 0 },
  mobile_menu: { shown: 27, total: 31 },
};

describe('the overview', () => {
  it('reads the answer of GET /admin/settings', () => {
    const parsed = overviewSchema.parse(overview);
    expect(parsed.general.departments).toBe(14);
    expect(parsed.mobile_menu).toEqual({ shown: 27, total: 31 });
    // The default-approver flags may be missing (an older server) and then read as "not default".
    expect(parsed.gate_pass).toMatchObject({ purchasing_uses_default: false, finance_uses_default: false });
  });

  it('accepts numbers sent as text and a missing host', () => {
    const parsed = overviewSchema.parse({
      ...overview,
      permissions: { people: '268' },
      email_authentication: { visible: false },
    });
    expect(parsed.permissions.people).toBe(268);
    expect(parsed.email_authentication).toEqual({ visible: false, host: null, encryption: null });
  });

  it('refuses an answer that is not the contract', () => {
    expect(() => overviewSchema.parse({ ...overview, calendar: undefined })).toThrow();
    expect(() => overviewSchema.parse(null)).toThrow();
  });
});

describe('the WhatsApp state', () => {
  it('reads state and connection, and fills what is missing', () => {
    expect(whatsappStatusSchema.parse({ enabled: true, connected: true, state: 'open' })).toMatchObject({ connected: true, state: 'open' });
    expect(whatsappStatusSchema.parse({})).toMatchObject({ enabled: false, connected: false, state: 'unknown', message: null });
  });
});

describe('the calendar', () => {
  const current: Calendar = { show_holidays: true, show_birthdays: false, show_trips: true, show_events: true, show_activities: false };

  it('reads five booleans and refuses a partial answer', () => {
    expect(calendarSchema.parse(current)).toEqual(current);
    expect(() => calendarSchema.parse({ show_holidays: true })).toThrow();
  });

  it('always builds a body with all five values, the current ones with the change put in', () => {
    const body = calendarBody(current, { show_events: false });
    expect(Object.keys(body).sort()).toEqual([...CALENDAR_KEYS].sort());
    expect(body).toEqual({ ...current, show_events: false });
    expect(calendarBody(current)).toEqual(current);
  });

  it('counts how many are on', () => {
    expect(calendarShown(current)).toBe(3);
  });
});

describe('the Security form', () => {
  const server = {
    session_timeout: 120,
    otp_expiry_minutes: 5,
    otp_max_attempts: 3,
    max_job_applications_hour: 20,
    profile_photo_max_kb: 5120,
    cv_upload_max_kb: 5120,
    cache_ttl_seconds: 300,
    exitpass_lead_time_enabled: false,
    exitpass_lead_hours: 12,
  };

  it('turns the answer into text fields and back into a body of eight numbers and a boolean', () => {
    const form = securityToForm(securitySchema.parse(server));
    expect(form.session_timeout).toBe('120');
    expect(securityFormSchema.safeParse(form).success).toBe(true);
    expect(securityBody(form)).toEqual(server);
  });

  it.each(Object.entries(SECURITY_RULES))('%s accepts its two ends and refuses one step outside', (key, rule) => {
    const base = securityToForm(securitySchema.parse(server));
    const check = (text: string) => securityFormSchema.safeParse({ ...base, [key]: text });

    expect(check(String(rule.min)).success).toBe(true);
    expect(check(String(rule.max)).success).toBe(true);
    for (const bad of [String(rule.min - 1), String(rule.max + 1), '', ' ', '12.5', '1e3', '-5', 'abc']) {
      const result = check(bad);
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0].message).toBe(rangeSentence(rule));
    }
  });

  it('has the ranges of the website', () => {
    expect(SECURITY_RULES).toEqual({
      session_timeout: { min: 5, max: 1440 },
      otp_expiry_minutes: { min: 1, max: 60 },
      otp_max_attempts: { min: 1, max: 10 },
      max_job_applications_hour: { min: 1, max: 100 },
      profile_photo_max_kb: { min: 512, max: 20480 },
      cv_upload_max_kb: { min: 512, max: 20480 },
      cache_ttl_seconds: { min: 30, max: 3600 },
      exitpass_lead_hours: { min: 1, max: 72 },
    });
  });

  it('trims the text before it counts', () => {
    const form: SecurityFormValues = { ...securityToForm(securitySchema.parse(server)), session_timeout: ' 45 ' };
    expect(securityFormSchema.safeParse(form).success).toBe(true);
    expect(securityBody(form).session_timeout).toBe(45);
  });
});

describe('the Branding form', () => {
  const server = {
    default_pagination: 15,
    service_charge_months: 12,
    city_ledger_credit_limit: 500,
    city_ledger_tx_limit: 50,
    buggy_notes_max_length: 2000,
    calendar_items_per_page: 30,
    activity_title_max_length: 120,
    feed_youtube_url_max: 500,
    exitpass_whatsapp_poll: true,
    exitpass_exec_recipients: 'Test One, Test Two',
  };

  it('round-trips the ten fields and sends no Google Reviews token', () => {
    const form = brandingToForm(brandingSchema.parse(server));
    expect(brandingFormSchema.safeParse(form).success).toBe(true);
    const body = brandingBody(form);
    expect(body).toEqual(server);
    expect(Object.keys(body)).toHaveLength(10);
    expect(Object.keys(body)).not.toContain('google_reviews_token');
  });

  it.each(Object.entries(BRANDING_RULES))('%s accepts its two ends and refuses one step outside', (key, rule) => {
    const base = brandingToForm(brandingSchema.parse(server));
    const check = (text: string) => brandingFormSchema.safeParse({ ...base, [key]: text });

    expect(check(String(rule.min)).success).toBe(true);
    expect(check(String(rule.max)).success).toBe(true);
    expect(check(String(rule.max + 1)).success).toBe(false);
    // One below the least: -1 for a range that starts at 0 (a minus sign is not a digit), else min - 1.
    expect(check(String(rule.min - 1)).success).toBe(false);
  });

  it('requires the Executive Office recipients, and at most 500 characters', () => {
    const base: BrandingFormValues = brandingToForm(brandingSchema.parse(server));
    expect(brandingFormSchema.safeParse({ ...base, exitpass_exec_recipients: '   ' }).success).toBe(false);
    expect(brandingFormSchema.safeParse({ ...base, exitpass_exec_recipients: 'a'.repeat(RECIPIENTS_MAX) }).success).toBe(true);
    expect(brandingFormSchema.safeParse({ ...base, exitpass_exec_recipients: 'a'.repeat(RECIPIENTS_MAX + 1) }).success).toBe(false);
  });

  it('reads a missing recipients answer as empty text, so the form asks for one', () => {
    expect(brandingSchema.parse({ ...server, exitpass_exec_recipients: null }).exitpass_exec_recipients).toBe('');
  });
});

describe('the gate pass lists', () => {
  const answer = {
    purchasing_approvers: [{ id: 71, staff_id: 'TP9001', name: 'Test Buyer', department: 'Test Stores', position: 'Buyer', avatar_url: null, known: true }],
    finance_approvers: [{ id: null, staff_id: 'TP9099', name: null, department: null, position: null, avatar_url: null, known: false }],
    purchasing_uses_default: false,
    finance_uses_default: false,
  };

  it('keeps a staff ID that matches nobody, with only its ID', () => {
    const parsed = gatePassSchema.parse(answer);
    expect(parsed.finance_approvers[0]).toMatchObject({ staff_id: 'TP9099', known: false, name: null, id: null });
  });

  it('sends both lists as staff IDs in the order shown', () => {
    const parsed = gatePassSchema.parse(answer);
    expect(gatePassBody({ purchasing: parsed.purchasing_approvers, finance: parsed.finance_approvers })).toEqual({
      purchasing_approvers: ['TP9001'],
      finance_approvers: ['TP9099'],
    });
    expect(gatePassBody({ purchasing: [], finance: [] })).toEqual({ purchasing_approvers: [], finance_approvers: [] });
  });
});

describe('the mobile menu', () => {
  const menu = mobileMenuSchema.parse({
    items: [
      { key: 'profile', label: 'Profile', description: 'Profile page', section: 'everyone', enabled: true },
      { key: 'service', label: 'Service $', description: 'Service charge balance', section: 'everyone', enabled: false },
      { key: 'employees', label: 'Employees', description: null, section: 'managers', enabled: true },
      { key: 'newer', label: 'Newer', section: 'somewhere_new', enabled: true },
    ],
    shown: 3,
    total: 4,
  });

  it('reads the items, and puts an unknown section with the first group', () => {
    expect(menu.items.map((item) => item.section)).toEqual(['everyone', 'everyone', 'managers', 'everyone']);
    expect(menu.items[2].description).toBe('');
  });

  it('puts one switch as asked and works the count out again, changing nothing else', () => {
    const off = withMenuItem(menu, 'profile', false);
    expect(off.shown).toBe(2);
    expect(off.items.find((item) => item.key === 'profile')?.enabled).toBe(false);
    expect(off.items.filter((item) => item.key !== 'profile')).toEqual(menu.items.filter((item) => item.key !== 'profile'));

    const on = withMenuItem(menu, 'service', true);
    expect(on.shown).toBe(4);
    expect(on.total).toBe(4);
    // The original is untouched.
    expect(menu.shown).toBe(3);
  });
});

describe('the scraper', () => {
  it('reads sources, fields and the last run, and keeps a secret field empty', () => {
    const parsed = scraperSchema.parse({
      sources: [
        {
          id: 'google',
          label: 'Google Places',
          kind: 'API',
          enabled: true,
          fields: [
            { key: 'api_key', label: 'API key', secret: true, value: null, configured: true },
            { key: 'place_id', label: 'Place ID', secret: false, value: 'place-id-text', configured: true },
          ],
        },
      ],
      sources_enabled: 1,
      last_run: '2026-11-22T06:00:12+05:00',
      last_result: { imported: 7, updated: null, errors: 1, ran_at: null },
      run_url: 'https://portal.example.test/company/settings/page?tab=scraper',
    });
    expect(parsed.sources[0].fields[0]).toMatchObject({ secret: true, value: null, configured: true });
    expect(parsed.last_result).toEqual({ imported: 7, updated: null, errors: 1, ran_at: null });
  });

  it('accepts a never-run scraper', () => {
    const parsed = scraperSchema.parse({ sources: [], sources_enabled: 0, last_run: null, last_result: null, run_url: null });
    expect(parsed.last_result).toBeNull();
    expect(parsed.run_url).toBeNull();
  });

  it('checks the text of a field the way the scraper classes read it', () => {
    expect(scraperFieldProblem('hotel_cc', 'mv')).toBeNull();
    expect(scraperFieldProblem('hotel_cc', 'mvx')).not.toBeNull();
    expect(scraperFieldProblem('property_id', '264513')).toBeNull();
    expect(scraperFieldProblem('property_id', '12a')).not.toBeNull();
    expect(scraperFieldProblem('hotel_url', 'https://example.test/hotel')).toBeNull();
    expect(scraperFieldProblem('hotel_url', 'ftp://example.test')).not.toBeNull();
    expect(scraperFieldProblem('api_key', 'key with space')).not.toBeNull();
    expect(scraperFieldProblem('api_key', 'AbC123_-')).toBeNull();
    expect(scraperFieldProblem('place_id', 'ChIJ-abc_1')).toBeNull();
    // A key the app does not know is the server's to judge.
    expect(scraperFieldProblem('something_else', 'anything')).toBeNull();
  });
});
