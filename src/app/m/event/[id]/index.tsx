import { useLocalSearchParams } from 'expo-router';

import { eventIdParam } from '@/modules/event/hooks';
import { EventDetailScreen } from '@/modules/event/screens/EventDetailScreen';

/** /m/event/<id>: one event, with Join or Leave. */
export default function EventDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EventDetailScreen id={eventIdParam(id)} />;
}
