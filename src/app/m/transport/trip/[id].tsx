import { useLocalSearchParams } from 'expo-router';

import { TripFormScreen } from '@/modules/transport/screens/TripFormScreen';

/**
 * /m/transport/trip/[id]: one trip, to change or delete it. `?month=YYYY-MM` says which month holds it; without it the phone reads
 * the running month. The screen is in src/modules/transport.
 */
export default function TripRoute() {
  const { id, month } = useLocalSearchParams<{ id: string; month?: string | string[] }>();
  return <TripFormScreen id={id} month={month} />;
}
