import { useLocalSearchParams } from 'expo-router';

import { TransportHomeScreen } from '@/modules/transport/screens/TransportHomeScreen';

/**
 * /m/transport: the speed boat log of one month. `?month=YYYY-MM` opens on that month; without it the running month is shown.
 * The screen is in src/modules/transport.
 */
export default function TransportRoute() {
  const { month } = useLocalSearchParams<{ month?: string | string[] }>();
  return <TransportHomeScreen month={month} />;
}
