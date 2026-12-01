import { useLocalSearchParams } from 'expo-router';

import { ActivitiesScreen } from '@/modules/activity/screens/ActivitiesScreen';

/** /m/activity: the calendar, the list and today. `?tab=list` and `?tab=today` open those tabs. The screen is in src/modules/activity. */
export default function ActivityIndexRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <ActivitiesScreen tab={tab} />;
}
