import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/modules/fsms/board/hooks';
import { FormsScreen } from '@/modules/fsms/admin/screens/FormsScreen';

/** /m/fsms/settings/forms?outlet=: the kitchen forms and services of each outlet. The screen is in src/modules/fsms/admin. */
export default function FsmsSettingsFormsRoute() {
  const { outlet } = useLocalSearchParams<{ outlet?: string | string[] }>();
  return <FormsScreen outlet={idParam(outlet)} />;
}
