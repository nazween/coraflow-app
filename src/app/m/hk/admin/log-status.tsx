import { useLocalSearchParams } from 'expo-router';

import { LogStatusScreen } from '@/modules/hk/admin/screens/LogStatusScreen';

/**
 * /m/hk/admin/log-status: who has logged their rooms. `?date=&slot=` come from the log notice and summary pushes; without them the
 * server picks the service day and the service whose cut-off has not passed.
 */
export default function HousekeepingAdminLogStatusRoute() {
  const { date, slot } = useLocalSearchParams<{ date?: string | string[]; slot?: string | string[] }>();
  return <LogStatusScreen date={date} slot={slot} />;
}
