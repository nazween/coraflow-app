import { LedgerScreen } from '@/modules/city_ledger/screens/LedgerScreen';

/** /m/city_ledger/admin: the All staff pane of the city ledger. Without city_ledger.admin it is the forbidden state. */
export default function CityLedgerAdminRoute() {
  return <LedgerScreen adminRoute />;
}
