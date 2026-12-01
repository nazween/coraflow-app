import { useLocalSearchParams } from 'expo-router';

import { InspectionsScreen } from '@/modules/audit/core/InspectionsScreen';

/** /m/audit/inspections: the inspections list. `?status=completed` and `?template=Snagging` open it filtered. The screen is in src/modules/audit/core. */
export default function InspectionsRoute() {
  const { status, template } = useLocalSearchParams<{ status?: string; template?: string }>();
  return <InspectionsScreen status={typeof status === 'string' ? status : undefined} template={typeof template === 'string' ? template : undefined} />;
}
