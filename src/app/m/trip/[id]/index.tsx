import { useLocalSearchParams } from 'expo-router';

import { TripDetailScreen } from '@/modules/trip/screens/TripDetailScreen';

/** /m/trip/[id]: one trip. The screen is in src/modules/trip. */
export default function TripDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TripDetailScreen id={Array.isArray(id) ? id[0] : id} />;
}
