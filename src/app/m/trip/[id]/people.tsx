import { useLocalSearchParams } from 'expo-router';

import { PeopleScreen } from '@/modules/trip/manage/screens/PeopleScreen';

/** /m/trip/[id]/people: the manager's list of who is on the trip. The screen is in src/modules/trip/manage. */
export default function TripPeopleRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PeopleScreen id={Array.isArray(id) ? id[0] : id} />;
}
