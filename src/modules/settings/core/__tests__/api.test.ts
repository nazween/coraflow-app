import { api } from '@/lib/api';

import {
  fetchCalendar,
  fetchMobileMenu,
  fetchOverview,
  fetchWhatsAppStatus,
  resetCalendar,
  saveBranding,
  saveCalendar,
  saveGatePass,
  saveMobileMenuItem,
  saveScraper,
  saveSecurity,
  searchApprovers,
} from '../api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'put', jest.Mock>;

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

const calendar = { show_holidays: true, show_birthdays: true, show_trips: false, show_events: true, show_activities: true };

describe('the reads', () => {
  it('reads the overview and checks the answer', async () => {
    mocked.get.mockResolvedValue({ data: { nonsense: true }, meta: {} });
    await expect(fetchOverview()).rejects.toThrow();
  });

  it('reads the calendar from its own path', async () => {
    mocked.get.mockResolvedValue({ data: calendar, meta: {} });
    const signal = new AbortController().signal;

    await expect(fetchCalendar(signal)).resolves.toMatchObject({ data: calendar });
    expect(mocked.get).toHaveBeenCalledWith('/admin/settings/calendar', { signal });
  });

  it('reads the mobile menu', async () => {
    mocked.get.mockResolvedValue({
      data: { items: [{ key: 'wifi', label: 'WiFi access', description: 'Staff WiFi codes', section: 'everyone', enabled: true }], shown: 1, total: 31 },
      meta: {},
    });
    const result = await fetchMobileMenu();
    expect(mocked.get).toHaveBeenCalledWith('/admin/settings/mobile-menu', {});
    expect(result.data.items[0].key).toBe('wifi');
  });

  it('asks for the WhatsApp state WITHOUT fresh=1, so the server answers from its 30-second cache', async () => {
    mocked.get.mockResolvedValue({ data: { enabled: true, connected: false, state: 'close', message: 'x', checked_at: null }, meta: {} });

    await fetchWhatsAppStatus();

    expect(mocked.get).toHaveBeenCalledTimes(1);
    const [path, options] = mocked.get.mock.calls[0];
    expect(path).toBe('/admin/notification-settings/whatsapp');
    expect(JSON.stringify(options)).not.toContain('fresh');
    expect(path).not.toContain('fresh');
  });

  it('searches approvers with q, and checks the people', async () => {
    mocked.get.mockResolvedValue({
      data: [{ id: 71, staff_id: 'TP9001', name: 'Test Buyer', department: 'Test Stores', position: 'Buyer', avatar_url: null }],
      meta: {},
    });
    const signal = new AbortController().signal;

    const people = await searchApprovers('buy', signal);

    expect(mocked.get).toHaveBeenCalledWith('/admin/settings/gate-pass/approver-search', { signal, query: { q: 'buy' } });
    expect(people[0]).toMatchObject({ staff_id: 'TP9001', known: true });
  });
});

describe('the writes', () => {
  it('saves all five calendar switches', async () => {
    mocked.put.mockResolvedValue({ data: calendar, meta: {} });

    await expect(saveCalendar(calendar)).resolves.toEqual(calendar);
    expect(mocked.put).toHaveBeenCalledWith('/admin/settings/calendar', calendar);
  });

  it('resets the calendar with a POST and no body', async () => {
    mocked.post.mockResolvedValue({ data: { ...calendar, show_trips: true }, meta: {} });

    await expect(resetCalendar()).resolves.toMatchObject({ show_trips: true });
    expect(mocked.post).toHaveBeenCalledWith('/admin/settings/calendar/reset', {});
  });

  it('saves the Security and Branding bodies as they are', async () => {
    const security = {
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
    mocked.put.mockResolvedValue({ data: security, meta: {} });
    await saveSecurity(security);
    expect(mocked.put).toHaveBeenLastCalledWith('/admin/settings/security', security);

    const branding = {
      default_pagination: 15,
      service_charge_months: 12,
      city_ledger_credit_limit: 500,
      city_ledger_tx_limit: 50,
      buggy_notes_max_length: 2000,
      calendar_items_per_page: 30,
      activity_title_max_length: 120,
      feed_youtube_url_max: 500,
      exitpass_whatsapp_poll: true,
      exitpass_exec_recipients: 'Test One',
    };
    mocked.put.mockResolvedValue({ data: branding, meta: {} });
    await saveBranding(branding);
    expect(mocked.put).toHaveBeenLastCalledWith('/admin/settings/branding', branding);
  });

  it('saves the two approver lists as staff IDs', async () => {
    const person = { id: 71, staff_id: 'TP9001', name: 'Test Buyer', department: null, position: null, avatar_url: null, known: true };
    mocked.put.mockResolvedValue({
      data: { purchasing_approvers: [person], finance_approvers: [], purchasing_uses_default: false, finance_uses_default: true },
      meta: {},
    });

    const saved = await saveGatePass({ purchasing: [person], finance: [] });

    expect(mocked.put).toHaveBeenCalledWith('/admin/settings/gate-pass', { purchasing_approvers: ['TP9001'], finance_approvers: [] });
    expect(saved.finance_uses_default).toBe(true);
  });

  it('flips one mobile menu key and sends that key alone', async () => {
    mocked.put.mockResolvedValue({ data: { items: [], shown: 26, total: 31 }, meta: {} });

    await saveMobileMenuItem('wifi', false);

    expect(mocked.put).toHaveBeenCalledWith('/admin/settings/mobile-menu', { items: { wifi: false } });
  });

  it('sends only the scraper changes it is given, under sources', async () => {
    mocked.put.mockResolvedValue({ data: { sources: [], sources_enabled: 0, last_run: null, last_result: null, run_url: null }, meta: {} });

    await saveScraper({ google: { enabled: false } });

    expect(mocked.put).toHaveBeenCalledWith('/admin/settings/scraper', { sources: { google: { enabled: false } } });
  });

  it('never passes an idempotency key of its own (the client makes a new one for every write)', async () => {
    mocked.put.mockResolvedValue({ data: calendar, meta: {} });
    await saveCalendar(calendar);
    expect(mocked.put.mock.calls[0]).toHaveLength(2);
  });
});
