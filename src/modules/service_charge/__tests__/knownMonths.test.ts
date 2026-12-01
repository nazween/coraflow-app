/**
 * What the loaded pages of the manage list prove about a month (`knowMonths`). A month that is in none of the loaded pages is called
 * new only when those pages prove that no page has it: saving a recorded month replaces it and tells every staff member, so a
 * wrong "not recorded" is costly. Nobody here is real.
 */
import { QueryClient } from '@tanstack/react-query';

import { knowMonths } from '../hooks';
import { manageKey } from '../keys';
import type { ManagedMonth, ManagePageMeta } from '../schemas';
import { PER_PAGE, createPortal, manageJson, type ServiceChargePortal } from '../testing/portal';

/** Fourteen months, November 2026 back to October 2025, newest first: two pages of twelve. */
function monthsBack(count: number): string[] {
  const names: string[] = [];
  let year = 2026;
  let month = 11;
  for (let index = 0; index < count; index += 1) {
    names.push(`${year}-${String(month).padStart(2, '0')}`);
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return names;
}

/** A stand-in that recorded the given months, newest first. */
function portalOf(months: readonly string[]): ServiceChargePortal {
  const base = createPortal().months[0];
  return createPortal({ months: months.map((month, index) => ({ ...base, id: 200 - index, month })) });
}

/**
 * Puts one page in a cache, as a read of GET /admin/service-charge would. `total` is the count that page's answer names: a page
 * read before the list changed names the count of that moment.
 */
function load(client: QueryClient, number: number, portal: ServiceChargePortal, total: number = portal.months.length): ManagedMonth[] {
  const rows: ManagedMonth[] = [...portal.months]
    .sort((a, b) => (a.month < b.month ? 1 : -1))
    .slice((number - 1) * PER_PAGE, number * PER_PAGE)
    .map((row) => manageJson(portal, row));
  const meta: ManagePageMeta = { page: number, per_page: PER_PAGE, total };
  client.setQueryData(manageKey(number), { data: rows, meta });
  return rows;
}

const FOURTEEN = monthsBack(14);
const standingOf = (client: QueryClient, shown: readonly ManagedMonth[] = []) => knowMonths(client, shown).standing;

describe('a month that is on a loaded page', () => {
  it('is recorded, also when only the rows on screen hold it', () => {
    const portal = portalOf(FOURTEEN);
    const client = new QueryClient();
    const first = load(client, 1, portal);

    const known = knowMonths(client);

    expect(known.rows).toHaveLength(12);
    expect(known.standing('2026-11')).toBe('recorded');
    expect(known.standing('2025-12')).toBe('recorded');
    // The rows on screen are the list when the cache holds nothing.
    expect(standingOf(new QueryClient(), first)('2026-11')).toBe('recorded');
  });

  it('lists every month of every loaded page, newest first, and lets the rows on screen win', () => {
    const portal = portalOf(FOURTEEN);
    const client = new QueryClient();
    load(client, 2, portal);
    const changed = { ...load(client, 1, portal)[0], amount: 1600 };

    const known = knowMonths(client, [changed]);

    expect(known.rows.map((row) => row.month)).toEqual(FOURTEEN);
    expect(known.rows[0].amount).toBe(1600);
  });
});

describe('a month that is in none of the loaded pages', () => {
  it('is unknown while no page has answered', () => {
    expect(standingOf(new QueryClient())('2026-12')).toBe('unknown');
  });

  it('is unknown while the first page has not answered, although a later one has', () => {
    const client = new QueryClient();
    load(client, 2, portalOf(FOURTEEN));

    expect(standingOf(client)('2026-12')).toBe('unknown');
    expect(standingOf(client)('2025-11')).toBe('recorded');
  });

  it('is new when it is newer than the oldest month of the first page, which a recorded one would be on', () => {
    const client = new QueryClient();
    load(client, 1, portalOf(FOURTEEN));

    expect(standingOf(client)('2026-12')).toBe('new');
    expect(standingOf(client)('2030-01')).toBe('new');
  });

  it('is unknown when it is older than the first page and a later page was never opened', () => {
    const client = new QueryClient();
    load(client, 1, portalOf(FOURTEEN));

    // On the second page, and below every recorded month: the first page cannot tell the two apart.
    expect(standingOf(client)('2025-11')).toBe('unknown');
    expect(standingOf(client)('2025-09')).toBe('unknown');
  });

  it('is recorded or new once every page is loaded', () => {
    const client = new QueryClient();
    const portal = portalOf(FOURTEEN);
    load(client, 1, portal);
    load(client, 2, portal);

    expect(standingOf(client)('2025-11')).toBe('recorded');
    expect(standingOf(client)('2025-10')).toBe('recorded');
    expect(standingOf(client)('2025-09')).toBe('new');
    expect(standingOf(client)('2020-01')).toBe('new');
  });

  it('is new below the oldest month when the first page is the only page', () => {
    const client = new QueryClient();
    load(client, 1, portalOf(monthsBack(6)));

    expect(standingOf(client)('2026-05')).toBe('new');
    expect(standingOf(client)('2026-12')).toBe('new');
  });

  it('is new for any month when nothing is recorded', () => {
    const client = new QueryClient();
    load(client, 1, portalOf([]));

    expect(standingOf(client)('2026-12')).toBe('new');
    expect(standingOf(client)('2020-01')).toBe('new');
  });

  it('is unknown when the loaded rows are fewer than the count: a page may hold the rows of a list that changed', () => {
    const client = new QueryClient();
    const portal = portalOf(FOURTEEN);
    load(client, 1, portal);
    // The second page answered when the list had thirteen months, so it held one row.
    const [only] = load(client, 2, portal, 13);
    client.setQueryData(manageKey(2), { data: [only], meta: { page: 2, per_page: PER_PAGE, total: 13 } });

    expect(standingOf(client)('2025-09')).toBe('unknown');
  });

  it('takes nothing as proven from a page whose answer names another page', () => {
    const client = new QueryClient();
    const portal = portalOf(FOURTEEN);
    // Asked for as the second page; the answer says it is the first.
    const rows = load(client, 2, portal);
    client.setQueryData(manageKey(2), { data: rows, meta: { page: 1, per_page: PER_PAGE, total: 14 } });

    expect(standingOf(client)('2025-11')).toBe('recorded');
    expect(standingOf(client)('2026-12')).toBe('unknown');
  });
});

describe('a page that is out of date', () => {
  it('proves nothing once a notice or a write has marked it out of date, but still gives its months', async () => {
    const client = new QueryClient();
    load(client, 1, portalOf(FOURTEEN));
    expect(standingOf(client)('2026-12')).toBe('new');

    // The page is not on screen, so nothing reads it again: it keeps the rows it had before a month was added.
    await client.invalidateQueries({ queryKey: manageKey(1), refetchType: 'none' });

    expect(standingOf(client)('2026-12')).toBe('unknown');
    expect(standingOf(client)('2026-11')).toBe('recorded');
  });

  it('proves nothing from a later page that is out of date, although every page is loaded', async () => {
    const client = new QueryClient();
    const portal = portalOf(FOURTEEN);
    load(client, 1, portal);
    load(client, 2, portal);
    expect(standingOf(client)('2025-09')).toBe('new');

    await client.invalidateQueries({ queryKey: manageKey(2), refetchType: 'none' });

    expect(standingOf(client)('2025-09')).toBe('unknown');
    expect(standingOf(client)('2025-10')).toBe('recorded');
    // The first page is still up to date and still proves a month newer than its oldest one.
    expect(standingOf(client)('2026-12')).toBe('new');
  });

  it('proves nothing from a page read before the screen opened (an earlier visit, or the disk)', () => {
    const client = new QueryClient();
    load(client, 1, portalOf(FOURTEEN));
    const readAt = client.getQueryState(manageKey(1))?.dataUpdatedAt ?? 0;

    expect(knowMonths(client, [], readAt).standing('2026-12')).toBe('new');
    expect(knowMonths(client, [], readAt + 1).standing('2026-12')).toBe('unknown');
    expect(knowMonths(client, [], readAt + 1).standing('2026-11')).toBe('recorded');
  });

  it('proves nothing when the loaded pages name different totals: the list changed between the two reads', () => {
    const client = new QueryClient();
    const portal = portalOf(FOURTEEN);
    load(client, 1, portal);
    load(client, 2, portal, 15);

    // Even a month newer than the first page: the page that names the other total may have been read after a month was added.
    expect(standingOf(client)('2026-12')).toBe('unknown');
    expect(standingOf(client)('2025-09')).toBe('unknown');
  });
});
