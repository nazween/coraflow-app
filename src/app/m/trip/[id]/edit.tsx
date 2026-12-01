import { useLocalSearchParams } from 'expo-router';

import { TripFormScreen } from '@/modules/trip/manage/screens/TripFormScreen';

/** /m/trip/[id]/edit: the form of an existing trip. The screen is in src/modules/trip/manage. */
export default function TripEditRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TripFormScreen intent="edit" id={Array.isArray(id) ? id[0] : id} />;
}
