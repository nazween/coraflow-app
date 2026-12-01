import { useLocalSearchParams } from 'expo-router';

import { PermissionsScreen } from '@/modules/settings/permissions/screens/PermissionsScreen';

/** /m/settings/permissions: who holds which permission. `?select=1` opens in select mode. The screen is in src/modules/settings/permissions. */
export default function PermissionsRoute() {
  const { select } = useLocalSearchParams<{ select?: string }>();
  return <PermissionsScreen startSelecting={(Array.isArray(select) ? select[0] : select) === '1'} />;
}
