import { useLocalSearchParams } from 'expo-router';

import { EditEmployeeScreen } from '@/modules/employee/screens/EditEmployeeScreen';

export default function EditEmployeeRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditEmployeeScreen id={Array.isArray(id) ? id[0] : id} />;
}
