import { useLocalSearchParams } from 'expo-router';

import { UserCodeScreen } from '@/modules/wifi/admin';

/**
 * /m/wifi/admin/user/[staffId]: one person's WiFi code. Only the staff ID is read: a name or department in the query is ignored,
 * so that a link cannot title one person's code with another person's name.
 */
export default function WifiUserCodeRoute() {
  const { staffId } = useLocalSearchParams<{ staffId: string }>();
  return <UserCodeScreen staffId={staffId ?? ''} />;
}
