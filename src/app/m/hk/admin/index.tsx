import { useLocalSearchParams } from 'expo-router';

import { DashboardScreen } from '@/modules/hk/admin/screens/DashboardScreen';

/**
 * /m/hk/admin: the housekeeping dashboard (date stepper, counts, visits by room, links to the other admin screens). `?date=YYYY-MM-DD`
 * opens one day; nothing is the service day.
 */
export default function HousekeepingAdminRoute() {
  const { date } = useLocalSearchParams<{ date?: string | string[] }>();
  return <DashboardScreen date={date} />;
}
