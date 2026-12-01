import { useLocalSearchParams } from 'expo-router';

import { SecurityScreen } from '@/modules/profile/security/SecurityScreen';

const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

/**
 * /m/profile/security: sign-in and security (PIN, passkeys, Google, Apple). The screen is in src/modules/profile/security.
 * `?setup=pin|passkey` opens that sheet on arrival (the Home "Sign in faster" card); `?social=google&status=...` is the link the
 * portal's last page opens when the Google connection is done, which the screen only takes as a hint.
 */
export default function SecurityRoute() {
  const { setup, social, status } = useLocalSearchParams<{ setup?: string | string[]; social?: string | string[]; status?: string | string[] }>();
  return <SecurityScreen setup={first(setup)} social={first(social)} status={first(status)} />;
}
