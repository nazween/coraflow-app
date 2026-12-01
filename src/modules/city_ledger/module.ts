import { defineModule } from '@/lib/modules';

import { cityLedgerNoticeKeys } from './keys';
import { STAFF_CODE } from './schemas';

/**
 * The website's page of one person's ledger (`/admin/city-ledger/staff/{staff_id}`) leads to that person's charges in the app. The
 * employee profile (Wave D) reaches a person's ledger through this link. A code that is not a staff code names no person, so the
 * link leads to the All staff list.
 */
function staffPage({ staffId }: Record<string, string>): string {
  return staffId !== undefined && STAFF_CODE.test(staffId) ? `/m/city_ledger/admin/${staffId}` : '/m/city_ledger/admin';
}

/**
 * City ledger (CL-01 to CL-07, wave C plan section 10): what a staff member has signed for in this period (the 21st to the 20th),
 * against the limit they set for themselves, and for the ledger administrators the same for all staff: search, one person's
 * charges, an amount edit and an Excel or CSV export.
 *
 * `/m/city_ledger` is the person's own ledger (Mine); a person with `city_ledger.admin` gets a Mine / All staff switch and the
 * screen opens on All staff. `/m/city_ledger/admin` always opens the All staff pane (the forbidden state without the
 * capability), and `/m/city_ledger/admin/[staffId]` is one person's charges. Home draws its own ledger card and tile (and the Admin
 * Home "Ledger alerts" card) from the server's answer and names these routes.
 *
 * Money is financial data about people: `persist: false` keeps every ledger query off the disk, and the last answers stay in memory
 * only. There is no outbox: the limit and an amount edit are online-only writes.
 *
 * Any change notice of the module (`city_ledger` / `ledger`) refreshes everything the module holds and Home's summary.
 */
export default defineModule({
  id: 'city_ledger',
  title: 'City Ledger',
  icon: 'book',
  group: 'everyday',
  order: 45,
  entry: '/m/city_ledger',
  menuCap: 'city_ledger.menu',
  keywords: ['ledger', 'spend', 'spending', 'limit', 'charges', 'freedom shop', 'city ledger'],
  persist: false,
  onNotice: () => cityLedgerNoticeKeys(),
  quickAction: { key: 'city_ledger', cap: 'city_ledger.access', route: '/m/city_ledger' },
  links: [
    { web: '/city-ledger', app: () => '/m/city_ledger' },
    { web: '/admin/city-ledger', app: () => '/m/city_ledger/admin' },
    { web: '/admin/city-ledger/staff/:staffId', app: staffPage },
  ],
});
