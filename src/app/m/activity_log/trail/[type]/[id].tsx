import { useLocalSearchParams } from 'expo-router';

import { TrailScreen } from '@/modules/activity_log/screens/TrailScreen';

/** /m/activity_log/trail/<trip|event|attendance_sheet>/<id>: the activity trail of one subject. Reached by route only. */
export default function ActivityLogTrailRoute() {
  const { type, id } = useLocalSearchParams<{ type: string; id: string }>();
  return <TrailScreen type={Array.isArray(type) ? type[0] : type} id={Array.isArray(id) ? id[0] : id} />;
}
