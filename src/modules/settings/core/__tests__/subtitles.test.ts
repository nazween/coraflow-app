import { overviewSchema } from '../schemas';
import {
  brandingSubtitle,
  calendarSubtitle,
  emailAuthSubtitle,
  feedSubtitle,
  gatePassSubtitle,
  generalSubtitle,
  mobileMenuSubtitle,
  notificationsSubtitle,
  permissionsSubtitle,
  scraperSubtitle,
  securitySubtitle,
  sourceLabel,
} from '../subtitles';
import { GATEWAY_OFFLINE, NOT_CHECKED, whatsappPill } from '../whatsapp';

const base = {
  general: { departments: 14 },
  calendar: { shown: 4, total: 5 },
  branding: { default_pagination: 15, city_ledger_credit_limit: 500 },
  notifications: { email_enabled: true, whatsapp_enabled: true },
  email_authentication: { visible: true, host: 'smtp.example.test', encryption: 'tls' },
  feed: { enabled_sources: ['tripadvisor', 'booking', 'google_places', 'google'] },
  scraper: { sources_enabled: 3, last_run: null },
  permissions: { people: 268 },
  security: { session_timeout: 120, otp_expiry_minutes: 10 },
  gate_pass: { purchasing: 3, finance: 1, purchasing_uses_default: false, finance_uses_default: false },
  mobile_menu: { shown: 27, total: 31 },
};
const make = (patch: object = {}) => overviewSchema.parse({ ...base, ...patch });

describe('the sub-lines of the top list', () => {
  it('says each row in plain words', () => {
    const o = make();
    expect(generalSubtitle(o)).toBe('14 departments');
    expect(calendarSubtitle(o)).toBe('4 of 5 calendar items shown');
    expect(brandingSubtitle(o)).toBe('15 per page · ledger credit limit 500');
    expect(notificationsSubtitle(o)).toBe('Email and WhatsApp on · SMS off');
    expect(emailAuthSubtitle(o)).toBe('smtp.example.test · TLS');
    expect(feedSubtitle(o)).toBe('TripAdvisor, Booking.com, Google');
    expect(scraperSubtitle(o)).toBe('3 review sources on');
    expect(permissionsSubtitle(o)).toBe('268 people');
    expect(securitySubtitle(o)).toBe('Session 120 min · code expires in 10 min');
    expect(gatePassSubtitle(o)).toBe('Purchasing: 3 approvers · Finance: 1 approver');
    expect(mobileMenuSubtitle(o)).toBe('27 of 31 apps shown');
  });

  it('uses the singular for one', () => {
    expect(generalSubtitle(make({ general: { departments: 1 } }))).toBe('1 department');
    expect(scraperSubtitle(make({ scraper: { sources_enabled: 1, last_run: null } }))).toBe('1 review source on');
    expect(permissionsSubtitle(make({ permissions: { people: 1 } }))).toBe('1 person');
  });

  it('describes the notification channels that are off', () => {
    expect(notificationsSubtitle(make({ notifications: { email_enabled: true, whatsapp_enabled: false } }))).toBe('Email on · WhatsApp off · SMS off');
    expect(notificationsSubtitle(make({ notifications: { email_enabled: false, whatsapp_enabled: true } }))).toBe('WhatsApp on · Email off · SMS off');
    expect(notificationsSubtitle(make({ notifications: { email_enabled: false, whatsapp_enabled: false } }))).toBe('Email and WhatsApp off · SMS off');
  });

  it('never says "nobody" for an empty approver list: the portal uses its own default approvers', () => {
    const line = gatePassSubtitle(make({ gate_pass: { purchasing: 0, finance: 2, purchasing_uses_default: true, finance_uses_default: false } }));
    expect(line).toBe('Purchasing: default approvers · Finance: 2 approvers');
    expect(line.toLowerCase()).not.toContain('nobody');
  });

  it('says "Not set up" while no mail host is stored, and drops an encryption of none', () => {
    expect(emailAuthSubtitle(make({ email_authentication: { visible: true, host: null, encryption: null } }))).toBe('Not set up');
    expect(emailAuthSubtitle(make({ email_authentication: { visible: true, host: 'smtp.example.test', encryption: 'none' } }))).toBe('smtp.example.test');
  });

  it('names review sources, and says so when none is on', () => {
    expect(sourceLabel('holidaycheck')).toBe('HolidayCheck');
    expect(sourceLabel('some_new_source')).toBe('Some new source');
    expect(feedSubtitle(make({ feed: { enabled_sources: [] } }))).toBe('No sources on');
  });
});

describe('the WhatsApp capsule', () => {
  it.each([
    [{ state: 'open', connected: true }, 'Connected', 'teal'],
    [{ state: 'connecting', connected: false }, 'Connecting', 'sky'],
    [{ state: 'close', connected: false }, 'Disconnected', 'coral'],
    [{ state: 'offline', connected: false }, 'Gateway offline', 'danger'],
    [{ state: 'disabled', connected: false }, 'Turned off', 'grey'],
    [{ state: 'unknown', connected: false }, 'Not checked', 'grey'],
    [{ state: 'something_new', connected: false }, 'Not checked', 'grey'],
  ])('%j shows "%s" in %s', (status, label, tone) => {
    expect(whatsappPill(status)).toMatchObject({ label, tone });
  });

  it('says "Not checked" before the first answer and "Gateway offline" after a failed request', () => {
    expect(whatsappPill(undefined)).toEqual(NOT_CHECKED);
    expect(whatsappPill(undefined, true)).toEqual(GATEWAY_OFFLINE);
  });

  it('shows every state with an icon and a word, never colour alone', () => {
    for (const status of [
      { state: 'open', connected: true },
      { state: 'close', connected: false },
      { state: 'offline', connected: false },
    ]) {
      const pill = whatsappPill(status);
      expect(pill.icon).toBeTruthy();
      expect(pill.label).toBeTruthy();
    }
  });
});
