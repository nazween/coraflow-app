import { ReportsScreen } from '@/modules/hk/admin/screens/ReportsScreen';

/** /m/hk/admin/minibar-reports: the same notice, with a read-only summary of the Minibar report. */
export default function HousekeepingAdminMinibarReportsRoute() {
  return <ReportsScreen kind="minibar" />;
}
