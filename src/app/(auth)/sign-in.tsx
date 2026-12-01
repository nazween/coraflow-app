import { useLocalSearchParams } from 'expo-router';

import { isSigninReason } from '@/features/signin/components/handover';
import { STAFF_ID_MAX_LENGTH } from '@/features/signin/schemas';
import { SignInScreen } from '@/features/signin/screens/SignInScreen';

/** A query value only when it arrived once, as a string (a repeated parameter arrives as an array). */
function single(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * /(auth)/sign-in: the password form. The PIN screen passes `reason` (a code, never a sentence) and `staffId`.
 * Any route can be opened from a link, so both are checked: an unknown reason shows nothing, and the staff id is
 * only a starting value, cut to the longest the server takes.
 */
export default function SignInRoute() {
  const params = useLocalSearchParams<{ reason?: string; staffId?: string }>();
  const reason = single(params.reason);
  const staffId = single(params.staffId)?.slice(0, STAFF_ID_MAX_LENGTH);
  return <SignInScreen reason={isSigninReason(reason) ? reason : null} staffId={staffId} />;
}
