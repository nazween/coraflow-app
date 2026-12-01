import { useLocalSearchParams } from 'expo-router';

import { idParam, monthParam } from '@/modules/fsms/board/hooks';
import { ReportsScreen } from '@/modules/fsms/admin/screens/ReportsScreen';

/** /m/fsms/reports?outlet=&month=: the month report of an outlet, with the CSV export. The screen is in src/modules/fsms/admin. */
export default function FsmsReportsRoute() {
  const { outlet, month } = useLocalSearchParams<{ outlet?: string | string[]; month?: string | string[] }>();
  return <ReportsScreen outlet={idParam(outlet)} month={monthParam(month)} />;
}
