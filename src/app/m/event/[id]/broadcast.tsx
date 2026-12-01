import { useLocalSearchParams } from 'expo-router';

import { eventIdParam } from '@/modules/event/hooks';
import { BroadcastScreen } from '@/modules/event/manage/screens/BroadcastScreen';

/** /m/event/<id>/broadcast: tell staff about an event. The screen is in src/modules/event/manage. */
export default function EventBroadcastRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <BroadcastScreen id={eventIdParam(id)} />;
}
