import { useLocalSearchParams } from 'expo-router';

import { ActivityFormScreen } from '@/modules/activity/screens/ActivityFormScreen';

/** /m/activity/new: a new activity. `?date=YYYY-MM-DD` is the day it starts on. */
export default function ActivityNewRoute() {
  const { date } = useLocalSearchParams<{ date?: string }>();
  return <ActivityFormScreen intent="create" date={date} />;
}
