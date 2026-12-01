/**
 * api.ts: the calls the runner and the report make beyond the core's client (task C-APP-AUD-02), against the real API client
 * with a fake fetch. Paths, bodies and mappers: the gateway routes and the three plain routes of the files task.
 */
import { configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { createFakeFetch, type FakeFetch } from '@/lib/api/testing/fakeFetch';

import {
  accessKey,
  deleteInspectionPhoto,
  fetchEmailTemplates,
  fetchInspection,
  fetchReportStatus,
  getInspectionAccess,
  pdfPath,
  saveAnnotatedPhoto,
  saveSignature,
  sendInspectionReport,
} from '../api';
import { auditKeys } from '../../keys';

const BASE = 'https://portal.example.test/api/v1';
const META = { tz: 'Indian/Maldives', datetime_format: 'Y-m-d H:i:s' };

function setup(): FakeFetch {
  const fake = createFakeFetch();
  configureApi({
    baseUrl: BASE,
    getToken: () => 'token-A',
    getDeviceId: () => 'device-label-1',
    appVersion: '3.0.0',
    buildNumber: '212',
    platform: 'ios',
    fetch: fake.fetch,
    random: () => 0,
  });
  return fake;
}

afterEach(() => {
  resetApiConfig();
});

const inspectionRow = { id: 12, template_name: 'Test template', status: 'in_progress', sections: [] };

describe('the access check', () => {
  it('is a plain GET next to the inspection, and its key is the inspection\'s key plus "access"', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { editable: false } } });
    const answer = await getInspectionAccess(12);
    expect(answer.data).toEqual({ editable: false });
    expect(fake.calls[0]?.method).toBe('GET');
    expect(fake.calls[0]?.url).toBe(`${BASE}/audit/inspections/12/access`);
    expect(accessKey(12)).toEqual([...auditKeys.inspection(12), 'access']);
    expect(accessKey(12)[0]).toBe('audit');
  });
});

describe('get_inspection', () => {
  it('reads the inspection the way the core\'s schema checks it, with the answer\'s meta', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { inspection: inspectionRow }, meta: META } });
    const answer = await fetchInspection(12);
    expect(answer.data.id).toBe(12);
    expect(answer.data.template_name).toBe('Test template');
    expect(answer.meta).toEqual(META);
    const url = new URL(fake.calls[0]?.url ?? '');
    expect(url.pathname).toBe('/api/v1/audit/read/get_inspection');
    expect(url.searchParams.get('id')).toBe('12');
  });

  it('refuses an answer that is not an inspection, instead of showing an empty runner', async () => {
    setup().enqueue({ json: { data: { inspection: { title: 'no id' } }, meta: META } });
    await expect(fetchInspection(12)).rejects.toThrow();
  });
});

describe('the online-only writes', () => {
  it('deletes a photo by its id', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: {}, meta: META } });
    await deleteInspectionPhoto(50);
    expect(fake.calls[0]?.url).toBe(`${BASE}/audit/write/delete_inspection_photo`);
    expect(JSON.parse(String(fake.calls[0]?.body))).toEqual({ photo_id: 50 });
    expect(fake.calls[0]?.headers['idempotency-key']).toBeTruthy();
  });

  it('sends an annotated photo as base64 without the data prefix, and answers the new address', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { new_url: 'https://portal.example.test/audit/annotated.jpg' }, meta: META } });
    const url = await saveAnnotatedPhoto(50, 'AAAA');
    expect(url).toBe('https://portal.example.test/audit/annotated.jpg');
    expect(JSON.parse(String(fake.calls[0]?.body))).toEqual({ photo_id: 50, image_data: 'AAAA' });
  });

  it('sends a signature as the website\'s save_signature takes it, with who signed', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { url: 'https://portal.example.test/audit/signatures/sig.png' }, meta: META } });
    const url = await saveSignature(12, 'data:image/png;base64,AAAA', { signer_name: 'Test Person' });
    expect(url).toBe('https://portal.example.test/audit/signatures/sig.png');
    expect(JSON.parse(String(fake.calls[0]?.body))).toEqual({ inspection_id: 12, signature_data: 'data:image/png;base64,AAAA', signer_name: 'Test Person' });
  });
});

describe('sending the report', () => {
  it('sends the recipients, the subject and the message, and reads the token', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { token: 'tok-1', sent_to: 2 }, meta: META } });
    const sent = await sendInspectionReport({ inspection_id: 12, to: 'a@example.test, b@example.test', subject: 'Report', message: 'Hi' });
    expect(sent).toEqual({ token: 'tok-1', sent_to: 2, replayed: false });
    expect(fake.calls[0]?.url).toBe(`${BASE}/audit/write/send_inspection_report`);
    expect(JSON.parse(String(fake.calls[0]?.body))).toEqual({ inspection_id: 12, to: 'a@example.test, b@example.test', subject: 'Report', message: 'Hi' });
  });

  it('passes the Idempotency-Key the screen kept for this attempt', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { token: 'tok-1', sent_to: 1 }, meta: META } });
    await sendInspectionReport({ inspection_id: 12, to: 'a@example.test', subject: 'Report', message: 'Hi' }, 'attempt-1');
    expect(fake.calls[0]?.headers['idempotency-key']).toBe('attempt-1');
  });

  it('reads a replay as queued with no token, so nothing is polled', async () => {
    setup().enqueue({ json: { data: null, meta: { replayed: true, refetch: true } } });
    expect(await sendInspectionReport({ inspection_id: 12, to: 'a@example.test', subject: 'Report', message: '' })).toEqual({ token: null, sent_to: null, replayed: true });
  });

  it('reads the progress of a token', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { state: { status: 'done', percent: 100, message: 'Report sent', sent_to: 2 } }, meta: META } });
    expect(await fetchReportStatus('tok-1')).toMatchObject({ status: 'done', percent: 100, sent_to: 2 });
    const url = new URL(fake.calls[0]?.url ?? '');
    expect(url.pathname).toBe('/api/v1/audit/read/inspection_report_status');
    expect(url.searchParams.get('token')).toBe('tok-1');
  });
});

describe('the e-mail templates and the PDF', () => {
  it('reads the saved e-mail templates', async () => {
    const fake = setup();
    fake.enqueue({ json: { data: { templates: [{ id: 3, template_id: '9', name: 'Weekly' }] }, meta: META } });
    expect((await fetchEmailTemplates()).data).toMatchObject([{ id: 3, template_id: 9, name: 'Weekly' }]);
    expect(String(fake.calls[0]?.url)).toContain('/audit/read/get_email_templates');
  });

  it('names the PDF of an inspection where the files task serves it', () => {
    expect(pdfPath(12)).toBe('/audit/inspections/12/pdf');
  });
});
