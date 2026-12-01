import { useLocalSearchParams } from 'expo-router';

import { StaffLedgerScreen } from '@/modules/city_ledger/screens/StaffLedgerScreen';

/**
 * /m/city_ledger/admin/[staffId]: one person's charges of a period, for a ledger administrator. Only the staff code and the period
 * (`?month=YYYY-MM`) are read from the route; a name in the link is never shown.
 */
export default function CityLedgerStaffRoute() {
  const { staffId, month } = useLocalSearchParams<{ staffId: string; month?: string | string[] }>();
  return <StaffLedgerScreen staffId={staffId ?? ''} month={Array.isArray(month) ? month[0] : month} />;
}
