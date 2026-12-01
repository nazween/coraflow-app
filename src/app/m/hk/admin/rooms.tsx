import { useLocalSearchParams } from 'expo-router';

import { RoomsScreen } from '@/modules/hk/admin/screens/RoomsScreen';

/** /m/hk/admin/rooms: the rooms board of the service day. `?status=` opens it with one status filter (the dashboard's count cards). */
export default function HousekeepingAdminRoomsRoute() {
  const { status } = useLocalSearchParams<{ status?: string | string[] }>();
  return <RoomsScreen status={status} />;
}
