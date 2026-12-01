import { useLocalSearchParams } from 'expo-router';

import { ReportScreen } from '@/modules/transport/screens/ReportScreen';

/**
 * /m/transport/report: the report of one month, with its export. `?month=YYYY-MM` opens on that month; without it the running
 * month is shown. The screen is in src/modules/transport.
 */
export default function ReportRoute() {
  const { month } = useLocalSearchParams<{ month?: string | string[] }>();
  return <ReportScreen month={month} />;
}
