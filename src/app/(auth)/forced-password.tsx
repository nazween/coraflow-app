import { ForcedPasswordScreen } from '@/features/signin/screens/ForcedPasswordScreen';

/** /(auth)/forced-password: the new password a first sign-in or an admin reset asks for. It cannot be dismissed. */
export default function ForcedPasswordRoute() {
  return <ForcedPasswordScreen />;
}
