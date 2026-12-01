import { useLocalSearchParams } from 'expo-router';

import { HodProfileScreen } from '@/modules/employee/hod/screens/HodProfileScreen';

export default function HodProfileRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HodProfileScreen id={Array.isArray(id) ? id[0] : id} />;
}
