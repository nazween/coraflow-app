import { useLocalSearchParams } from 'expo-router';

import { SigninMethodsScreen } from '@/modules/signin_admin/screens/SigninMethodsScreen';

/** /m/signin_admin/<users.id>: one person's sign-in methods (sysadmin). The screen is in src/modules/signin_admin. */
export default function SigninMethodsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SigninMethodsScreen id={Array.isArray(id) ? id[0] : id} />;
}
