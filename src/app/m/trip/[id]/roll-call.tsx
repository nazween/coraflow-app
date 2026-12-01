import { useLocalSearchParams } from 'expo-router';

import { RollCallScreen } from '@/modules/trip/manage/screens/RollCallScreen';

/** /m/trip/[id]/roll-call: the gate's roll call. The screen is in src/modules/trip/manage. */
export default function TripRollCallRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RollCallScreen id={Array.isArray(id) ? id[0] : id} />;
}
