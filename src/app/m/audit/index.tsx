import { useLocalSearchParams } from 'expo-router';

import { AuditHomeScreen } from '@/modules/audit/core/AuditHomeScreen';

/** /m/audit: the CoraAudit home. `?tab=snagging` opens "Recent inspections" on another template family. The screen is in src/modules/audit/core. */
export default function AuditHomeRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <AuditHomeScreen tab={typeof tab === 'string' ? tab : undefined} />;
}
