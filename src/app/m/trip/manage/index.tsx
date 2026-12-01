import { useLocalSearchParams } from 'expo-router';

import { ManageScreen } from '@/modules/trip/manage/screens/ManageScreen';

/** /m/trip/manage: the trips a manager looks after (?tab=history opens on History). The screen is in src/modules/trip/manage. */
export default function TripManageRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <ManageScreen tab={tab} />;
}
