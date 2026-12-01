import { configureApi, type FetchLike } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { FAKE_BASE_URL, createFakeServer, type FakeServer } from '@/testing/fakeServer';

import {
  PAGE_SIZE,
  approvePath,
  fetchApprovalsPending,
  fetchPass,
  fetchPassPage,
  fetchQrLinks,
  fetchUnits,
  passPath,
  pdfFileName,
  pdfPath,
  rejectPath,
} from '../api';
import { installGatePassRoutes, pass, pending, type GatePassPortal } from '../testing/fixtures';

let server: FakeServer;
let portal: GatePassPortal;

beforeEach(() => {
  server = createFakeServer();
  portal = installGatePassRoutes(server, [pass(1), pending(2), pass(3, { stage: 'finance' })], {
    qr: { 11: { receiver: { url: 'https://portal.example.test/gatepass/public/receiver/abc', used: false }, items_received: null } },
  });
  const token = server.issueToken('hod');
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

describe('paths', () => {
  it('names the routes of the write calls and the PDF, with the id encoded', () => {
    expect(passPath(12)).toBe('/gate-passes/12');
    expect(approvePath(12)).toBe('/gate-passes/12/approve');
    expect(rejectPath(12)).toBe('/gate-passes/12/reject');
    expect(pdfPath(12)).toBe('/gate-passes/12/pdf');
    expect(pdfPath('1/../x')).toBe('/gate-passes/1%2F..%2Fx/pdf');
  });

  it('names the PDF as the server does, and cleans a number that has odd characters', () => {
    expect(pdfFileName('GP-0012')).toBe('GatePass-GP-0012.pdf');
    expect(pdfFileName('GP 0012/x')).toBe('GatePass-GP-0012-x.pdf');
    expect(pdfFileName('')).toBe('GatePass-pass.pdf');
  });
});

describe('the lists', () => {
  it('asks the all list with the scope and the page size, and reads the rows', async () => {
    const { data, meta } = await fetchPassPage('all', undefined);
    expect(data.map((row) => row.number)).toEqual(['GP-0001', 'GP-0002', 'GP-0003']);
    expect(meta.has_more).toBe(false);
    const [sent] = server.requests('GET /gate-passes');
    expect(sent.query).toMatchObject({ scope: 'all', limit: String(PAGE_SIZE) });
    expect(sent.query.cursor).toBeUndefined();
  });

  it('asks the mine list with scope mine', async () => {
    portal.mine = [12];
    const { data } = await fetchPassPage('mine', 'next-page');
    expect(data.map((row) => row.id)).toEqual([12]);
    expect(server.requests('GET /gate-passes')[0].query).toMatchObject({ scope: 'mine', cursor: 'next-page' });
  });

  it('asks the approvals route for the To approve list, with no scope', async () => {
    const { data } = await fetchPassPage('approvals', undefined);
    expect(data.map((row) => row.id)).toEqual([12]);
    const [sent] = server.requests('GET /gate-passes/approvals');
    expect(sent.query.scope).toBeUndefined();
    expect(server.requests('GET /gate-passes')).toHaveLength(0);
  });

  it('reads the number that waits', async () => {
    await expect(fetchApprovalsPending()).resolves.toBe(1);
  });
});

describe('one pass', () => {
  it('reads the pass in full', async () => {
    const found = await fetchPass(12);
    expect(found.items).toHaveLength(2);
    expect(found.can.approve).toBe(true);
  });

  it('says 404 for a pass that is not there', async () => {
    await expect(fetchPass(999)).rejects.toMatchObject({ status: 404 });
  });

  it('reads the two form links, and asks for them on their own route', async () => {
    const links = await fetchQrLinks(11);
    expect(links.receiver).toEqual({ url: 'https://portal.example.test/gatepass/public/receiver/abc', used: false });
    expect(links.items_received).toBeNull();
    expect(server.requests('GET /gate-passes/:id/qr-links')).toHaveLength(1);
  });
});

describe('units', () => {
  it('asks with no q for the default list', async () => {
    const units = await fetchUnits('');
    expect(units).toContain('Box');
    expect(server.requests('GET /gate-passes/units')[0].query.q).toBeUndefined();
  });

  it('sends what was typed, trimmed, and gets the narrowed list', async () => {
    const units = await fetchUnits('  k ');
    expect(units).toEqual(['Kg']);
    expect(server.requests('GET /gate-passes/units')[0].query.q).toBe('k');
  });
});
