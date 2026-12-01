import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/modules/fsms/board/hooks';
import { AccessScreen } from '@/modules/fsms/admin/screens/AccessScreen';

/** /m/fsms/settings/access?person=: who has access and what each person does; a person named opens their sheet. */
export default function FsmsSettingsAccessRoute() {
  const { person } = useLocalSearchParams<{ person?: string | string[] }>();
  return <AccessScreen person={idParam(person)} />;
}
