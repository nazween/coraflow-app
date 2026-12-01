import { AuthLayout } from '@/features/signin/components/AuthLayout';

/** The sign-in group: no tab bar, a plain stack; each sign-in screen draws the brand gradient itself (BrandFrame). The layout is in the sign-in feature. */
export default function AuthGroupLayout() {
  return <AuthLayout />;
}
