import { EventFormScreen } from '@/modules/event/manage/screens/EventFormScreen';

/** /m/event/new: a new event, for everyone or for teams. The screen is in src/modules/event/manage. */
export default function EventNewRoute() {
  return <EventFormScreen intent="create" />;
}
