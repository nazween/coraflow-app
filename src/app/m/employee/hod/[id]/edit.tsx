import { useLocalSearchParams } from 'expo-router';

import { HodEditScreen } from '@/modules/employee/hod/screens/HodEditScreen';

export default function HodEditRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HodEditScreen id={Array.isArray(id) ? id[0] : id} />;
}
