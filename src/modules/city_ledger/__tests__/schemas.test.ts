/**
 * What the portal sends, checked with zod (schemas.ts) and mapped to the shapes the screens use (api.ts). A key a newer server adds is
 * ignored; a row that cannot be drawn is left out; an answer that is not the contract fails the load.
 */
import { configureApi, type FetchLike } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { ok } from '@/testing/envelope';
import { FAKE_BASE_URL, createFakeServer, type FakeServer } from '@/testing/fakeServer';

import { fetchAdminPage, fetchCurrent, fetchLedgerPage, fetchStaffLedger, pageOf, pagingOf, saveLimit, toTransaction, updateAmount, exportRequest, staffPath, transactionPath } from '../api';
import { adminAnswerSchema, amountChangeAnswerSchema, currentAnswerSchema, isNotifyMethod, ledgerAnswerSchema, settingsAnswerSchema, staffAnswerSchema } from '../schemas';

const PERIOD = { start: '2026-11-21', end: '2026-12-20' };
const CHARGE = { id: 101, posted_at: '2026-11-22T09:15:00+05:00', outlet: 'Freedom Shop', check_num: '48302', amount: 11.3, items: ['Shampoo'] };

function ledger(overrides: Record<string, unknown> = {}) {
  return {
    month: '2026-12',
    period: PERIOD,
    total: 51.2,
    freedom_shop_total: 18.8,
    other_outlets_total: 32.4,
    last_synced_at: '2026-11-22T09:38:00+05:00',
    limit: { enabled: true, limit: 60, methods: ['whatsapp'] },
    transactions: [CHARGE],
    ...overrides,
  };
}

describe('GET /city-ledger', () => {
  it('reads the whole answer', () => {
    const answer = ledgerAnswerSchema.parse(ledger());
    expect(answer.total).toBe(51.2);
    expect(answer.period).toEqual(PERIOD);
    expect(answer.limit).toEqual({ enabled: true, limit: 60, methods: ['whatsapp'] });
    expect(answer.transactions).toHaveLength(1);
  });

  it('keeps only the two ways to reach a person, each once, whatsapp before email', () => {
    const answer = ledgerAnswerSchema.parse(ledger({ limit: { enabled: 1, limit: '60.00', methods: ['email', 'sms', 'whatsapp', 'email'] } }));
    expect(answer.limit).toEqual({ enabled: true, limit: 60, methods: ['whatsapp', 'email'] });
    expect(isNotifyMethod('email')).toBe(true);
    expect(isNotifyMethod('sms')).toBe(false);
  });

  it('counts a missing or null limit as 0, which means no limit', () => {
    expect(ledgerAnswerSchema.parse(ledger({ limit: { enabled: false, limit: null, methods: null } })).limit).toEqual({
      enabled: false,
      limit: 0,
      methods: [],
    });
  });

  it('takes an amount sent as a decimal text, and leaves out a row that cannot be drawn', () => {
    const answer = ledgerAnswerSchema.parse(
      ledger({ transactions: [{ ...CHARGE, amount: '11.30' }, { ...CHARGE, id: 'x' }, { ...CHARGE, id: 2, amount: 'abc' }, { nonsense: true }] }),
    );
    expect(answer.transactions.map((row) => [row.id, row.amount])).toEqual([[101, 11.3]]);
  });

  it('cleans the optional fields: blank text is null, items are trimmed names', () => {
    const answer = ledgerAnswerSchema.parse(ledger({ transactions: [{ ...CHARGE, outlet: '  ', check_num: null, posted_at: undefined, items: [' Tea ', '', 3, {}] }] }));
    expect(answer.transactions[0]).toMatchObject({ outlet: null, check_num: null, posted_at: null, items: ['Tea', '3'] });
  });

  it('ignores a key a newer server adds', () => {
    expect(ledgerAnswerSchema.parse(ledger({ something_new: 1 })).total).toBe(51.2);
  });

  it('fails the load when the answer is not the contract', () => {
    expect(() => ledgerAnswerSchema.parse(ledger({ transactions: 'nope' }))).toThrow();
    expect(() => ledgerAnswerSchema.parse({ month: '2026-12' })).toThrow();
    expect(() => ledgerAnswerSchema.parse(null)).toThrow();
    expect(() => ledgerAnswerSchema.parse(ledger({ total: 'many' }))).toThrow();
  });
});

describe('the other answers', () => {
  it('reads GET /city-ledger/current', () => {
    const answer = currentAnswerSchema.parse({
      has_data: true,
      total: 51.2,
      month: '2026-12',
      month_name: 'December 2026',
      period: PERIOD,
      limit: { enabled: true, limit: 60 },
    });
    expect(answer).toMatchObject({ has_data: true, total: 51.2, month: '2026-12', limit: { enabled: true, limit: 60 } });
  });

  it('reads PUT /city-ledger/settings', () => {
    expect(settingsAnswerSchema.parse({ limit: { enabled: true, limit: 45, methods: ['email'] } }).limit).toEqual({
      enabled: true,
      limit: 45,
      methods: ['email'],
    });
  });

  it('reads GET /admin/city-ledger, with a person who has no limit ratio and one with no user row', () => {
    const answer = adminAnswerSchema.parse({
      period: PERIOD,
      total_amount: 160.45,
      staff_count: 2,
      rows: [
        { staff_id: 'TEST0001', name: 'Test Person One', department: 'Spa', position: null, status: 'Active', amount: 88.6, transaction_count: 9, last_synced_at: null, limit_ratio: 0.92 },
        { staff_id: 'TEST0099', name: null, department: null, position: null, status: null, amount: 71.85, transaction_count: '4', last_synced_at: null, limit_ratio: null },
        { name: 'no staff id' },
      ],
    });
    expect(answer.staff_count).toBe(2);
    expect(answer.rows).toHaveLength(2);
    expect(answer.rows[0].limit_ratio).toBe(0.92);
    expect(answer.rows[1]).toMatchObject({ name: null, limit_ratio: null, transaction_count: 4 });
  });

  it('reads GET /admin/city-ledger/staff/{staffId}, with a staff code that matches no user', () => {
    const answer = staffAnswerSchema.parse({ staff: null, month: '2026-12', period: PERIOD, transactions: [CHARGE], total_amount: 11.3 });
    expect(answer.staff).toBeNull();
    expect(answer.transactions).toHaveLength(1);
    const named = staffAnswerSchema.parse({
      staff: { id: 7, staff_id: 'TEST0001', name: 'Test Person One', department: 'Spa', position: 'Agent' },
      month: '2026-12',
      period: PERIOD,
      transactions: [],
      total_amount: 0,
    });
    expect(named.staff).toMatchObject({ id: 7, staff_id: 'TEST0001' });
  });

  it('reads PATCH /admin/city-ledger/transactions/{id}', () => {
    const answer = amountChangeAnswerSchema.parse({ transaction: { ...CHARGE, amount: 15 }, total_amount: 20 });
    expect(answer.transaction.amount).toBe(15);
    expect(answer.total_amount).toBe(20);
    expect(() => amountChangeAnswerSchema.parse({ total_amount: 20 })).toThrow();
  });
});

describe('the paging of a page-numbered answer', () => {
  it('reads a cursor as a page number, and anything else as page 1', () => {
    expect(pageOf(undefined)).toBe(1);
    expect(pageOf('3')).toBe(3);
    expect(pageOf('0')).toBe(1);
    expect(pageOf('abc')).toBe(1);
    expect(pageOf('2.9')).toBe(2);
  });

  it('points the cursor at the next page while the total says there is one', () => {
    expect(pagingOf({ page: 1, per_page: 25, total: 60 }, 1, 25, 25)).toMatchObject({ next_cursor: '2', has_more: true, total: 60 });
    expect(pagingOf({ page: 3, per_page: 25, total: 60 }, 3, 25, 10)).toMatchObject({ next_cursor: null, has_more: false });
    expect(pagingOf({ page: 2, per_page: 25, total: 50 }, 2, 25, 25)).toMatchObject({ next_cursor: null, has_more: false });
  });

  it('judges by the size of the page when the answer has no total', () => {
    expect(pagingOf({}, 1, 25, 25)).toMatchObject({ next_cursor: '2', has_more: true });
    expect(pagingOf({}, 1, 25, 24)).toMatchObject({ next_cursor: null, has_more: false });
  });
});

describe('the calls', () => {
  afterEach(() => {
    resetApiConfig();
  });

  /** A fake portal behind the real API client, with a signed-in person's token. */
  async function withServer(setup: (server: FakeServer) => void) {
    const server = createFakeServer();
    setup(server);
    const token = server.issueToken('admin');
    configureApi({
      baseUrl: FAKE_BASE_URL,
      appVersion: '3.0.0',
      buildNumber: '1',
      platform: 'ios',
      fetch: server.fetch as FetchLike,
      getToken: () => token,
      random: () => 0,
    });
    return server;
  }

  it('asks for a month and, from page 2, a page, and maps the answer to camelCase', async () => {
    const server = await withServer((s) => s.get('/city-ledger', ok(ledger(), { page: 1, per_page: 25, total: 40 })));
    const first = await fetchLedgerPage('2026-12', undefined);
    expect(server.requests('GET /city-ledger')[0].query).toEqual({ month: '2026-12' });
    expect(first.data[0]).toEqual({ id: 101, postedAt: '2026-11-22T09:15:00+05:00', outlet: 'Freedom Shop', checkNumber: '48302', amount: 11.3, items: ['Shampoo'] });
    expect(first.meta).toMatchObject({ page: 1, next_cursor: '2', has_more: true, total: 40 });
    expect(first.meta.ledger).toMatchObject({ total: 51.2, freedomShopTotal: 18.8, otherOutletsTotal: 32.4, lastSyncedAt: '2026-11-22T09:38:00+05:00' });

    await fetchLedgerPage('2026-12', '2');
    expect(server.requests('GET /city-ledger')[1].query).toEqual({ month: '2026-12', page: '2' });
  });

  it('maps the first-paint answer', async () => {
    await withServer((s) =>
      s.get('/city-ledger/current', ok({ has_data: true, total: 51.2, month: '2026-12', month_name: 'December 2026', period: PERIOD, limit: { enabled: true, limit: 60 } })),
    );
    const { data } = await fetchCurrent();
    expect(data).toEqual({ hasData: true, total: 51.2, month: '2026-12', monthName: 'December 2026', period: PERIOD, limit: { enabled: true, limit: 60 } });
  });

  it('sends the whole limit body with PUT and maps the stored limit', async () => {
    const server = await withServer((s) => s.put('/city-ledger/settings', ok({ limit: { enabled: true, limit: 45, methods: ['email'] } })));
    const stored = await saveLimit({ notify_enabled: true, limit: 45, notify_methods: ['email'] });
    expect(stored).toEqual({ enabled: true, limit: 45, methods: ['email'] });
    expect(server.requests('PUT /city-ledger/settings')[0].body).toEqual({ notify_enabled: true, limit: 45, notify_methods: ['email'] });
  });

  it('leaves an empty search and page 1 out of the All staff query', async () => {
    const server = await withServer((s) =>
      s.get('/admin/city-ledger', ok({ period: PERIOD, total_amount: 0, staff_count: 0, rows: [] }, { page: 1, per_page: 50, total: 0 })),
    );
    const none = await fetchAdminPage('2026-12', '', undefined);
    expect(server.requests('GET /admin/city-ledger')[0].query).toEqual({ month: '2026-12' });
    expect(none.meta.header).toEqual({ period: PERIOD, totalAmount: 0, staffCount: 0 });
    await fetchAdminPage('2026-12', 'test', '2');
    expect(server.requests('GET /admin/city-ledger')[1].query).toEqual({ month: '2026-12', search: 'test', page: '2' });
  });

  it('maps a staff page and keeps the staff code out of any other place than the path', async () => {
    await withServer((s) => s.get('/admin/city-ledger/staff/:staffId', ok({ staff: null, month: '2026-12', period: PERIOD, transactions: [CHARGE], total_amount: 11.3 })));
    const { data } = await fetchStaffLedger('TEST0001', '2026-12');
    expect(data.staff).toBeNull();
    expect(data.totalAmount).toBe(11.3);
    expect(data.transactions).toEqual([toTransaction(ledgerAnswerSchema.parse(ledger()).transactions[0])]);
  });

  it('patches an amount with an idempotency key and maps the answer', async () => {
    const server = await withServer((s) =>
      s.patch('/admin/city-ledger/transactions/:id', ok({ transaction: { ...CHARGE, amount: 15 }, total_amount: 20 }), { idempotency: 'required' }),
    );
    const change = await updateAmount(101, 15);
    expect(change).toMatchObject({ totalAmount: 20, transaction: { id: 101, amount: 15 } });
    const [sent] = server.requests('PATCH /admin/city-ledger/transactions/:id');
    expect(sent.body).toEqual({ amount: 15 });
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it('writes the paths of a person and of a charge', () => {
    expect(staffPath('TEST0001')).toBe('/admin/city-ledger/staff/TEST0001');
    expect(staffPath(' a/b ')).toBe('/admin/city-ledger/staff/a%2Fb');
    expect(transactionPath(101)).toBe('/admin/city-ledger/transactions/101');
  });

  it('describes the export of a period as Excel or CSV', () => {
    expect(exportRequest('2026-12', 'xlsx')).toEqual({
      path: '/admin/city-ledger/export',
      query: { month: '2026-12', format: 'xlsx' },
      fileName: 'city-ledger-2026-12.xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    expect(exportRequest('2026-12', 'csv')).toMatchObject({ fileName: 'city-ledger-2026-12.csv', mime: 'text/csv' });
  });
});
