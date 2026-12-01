import { useLocalSearchParams } from 'expo-router';

import { LedgerScreen } from '@/modules/city_ledger/screens/LedgerScreen';

/**
 * /m/city_ledger: the person's own ledger (Mine). A ledger administrator gets the Mine / All staff switch and lands on All staff; `?pane=mine`
 * lands on Mine instead. The screen is in src/modules/city_ledger.
 */
export default function CityLedgerRoute() {
  const { pane } = useLocalSearchParams<{ pane?: string | string[] }>();
  const value = Array.isArray(pane) ? pane[0] : pane;
  return <LedgerScreen initialPane={value === 'mine' || value === 'all' ? value : undefined} />;
}
