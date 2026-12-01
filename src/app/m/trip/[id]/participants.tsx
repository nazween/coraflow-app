import { useLocalSearchParams } from 'expo-router';

import { ParticipantsScreen } from '@/modules/trip/screens/ParticipantsScreen';

/** /m/trip/[id]/participants: who is on the trip. The screen is in src/modules/trip. */
export default function TripParticipantsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ParticipantsScreen id={Array.isArray(id) ? id[0] : id} />;
}
