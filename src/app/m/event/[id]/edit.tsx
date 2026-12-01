import { useLocalSearchParams } from 'expo-router';

import { eventIdParam } from '@/modules/event/hooks';
import { EventFormScreen } from '@/modules/event/manage/screens/EventFormScreen';

/** /m/event/<id>/edit: change an event. The screen is in src/modules/event/manage. */
export default function EventEditRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EventFormScreen intent="edit" id={eventIdParam(id)} />;
}
