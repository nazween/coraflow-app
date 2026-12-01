import { useLocalSearchParams } from 'expo-router';

import { eventIdParam } from '@/modules/event/hooks';
import { ParticipantsScreen } from '@/modules/event/screens/ParticipantsScreen';

/** /m/event/<id>/participants: who is on the event. */
export default function EventParticipantsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ParticipantsScreen id={eventIdParam(id)} />;
}
