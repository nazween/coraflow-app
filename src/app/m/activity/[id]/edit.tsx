import { useLocalSearchParams } from 'expo-router';

import { ActivityFormScreen } from '@/modules/activity/screens/ActivityFormScreen';

/** /m/activity/[id]/edit: change an activity. The screen is in src/modules/activity. */
export default function ActivityEditRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ActivityFormScreen intent="edit" id={id} />;
}
