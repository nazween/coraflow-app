import { useLocalSearchParams } from 'expo-router';

import { AttendanceScreen } from '@/modules/activity/extras/screens/AttendanceScreen';

/** /m/activity/[id]/attendance: who was marked present. The screen is in src/modules/activity/extras. */
export default function ActivityAttendanceRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AttendanceScreen id={id} />;
}
