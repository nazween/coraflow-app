import { useLocalSearchParams } from 'expo-router';

import { PersonScreen } from '@/modules/settings/permissions/screens/PersonScreen';

/** /m/settings/permissions/user/<id>: one person's permissions. <id> is the numeric users.id; anything else is "not found". */
export default function PermissionsPersonRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <PersonScreen id={Array.isArray(id) ? id[0] : id} />;
}
