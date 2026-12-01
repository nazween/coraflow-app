import { useLocalSearchParams } from 'expo-router';

import { ActivityDetailScreen } from '@/modules/activity/screens/ActivityDetailScreen';

/** /m/activity/[id]: one activity. The screen is in src/modules/activity. */
export default function ActivityDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ActivityDetailScreen id={id} />;
}
