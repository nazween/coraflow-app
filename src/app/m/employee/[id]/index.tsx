import { useLocalSearchParams } from 'expo-router';

import { ProfileScreen } from '@/modules/employee/screens/ProfileScreen';

export default function EmployeeProfileRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ProfileScreen id={Array.isArray(id) ? id[0] : id} />;
}
