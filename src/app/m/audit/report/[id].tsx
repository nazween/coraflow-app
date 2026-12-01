import { useLocalSearchParams } from 'expo-router';

import { ReportScreen } from '@/modules/audit/runner/screens/ReportScreen';

/**
 * /m/audit/report/[id]: the report of an inspection. The screen is in src/modules/audit/runner (task C-APP-AUD-02). An id that
 * is not a whole number never opens a report: the screen says that the inspection does not exist.
 */
export default function AuditReportRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const parsed = typeof id === 'string' && /^[1-9]\d*$/.test(id) ? Number(id) : Number.NaN;
  return <ReportScreen inspectionId={Number.isSafeInteger(parsed) ? parsed : 0} />;
}
