import React from 'react';
import { router } from 'expo-router';

import { useCan } from '@/lib/modules';
import { EmptyState, ForbiddenState, Group, NavBar, Screen } from '@/ui';

/** Back to where the screen was opened from; with nothing under it (a link or a push), to the Home tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/home');
}

/**
 * /m/signin_admin: the module has no list of its own. The screen that matters is one person's methods
 * (`/m/signin_admin/<users.id>`), opened from that person's profile in Employees, so this page says so and, for a person
 * who may open Employees, offers the way there. Anyone without `signin_admin.access` sees the "no access" card.
 */
export function SigninAdminIndexScreen() {
  const canAccess = useCan('signin_admin.access');
  const canOpenEmployees = useCan('employee.access');

  return (
    <Screen
      testID="signin-admin-index-screen"
      navBar={<NavBar title="Sign-in methods" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />}
    >
      <Group>
        {canAccess ? (
          <EmptyState
            testID="signin-admin-index"
            icon="key"
            tone="fill"
            title="Open it from a profile"
            message="Sign-in methods are opened from an employee's profile. Choose a person in Employees, then Sign-in methods, to see their PIN, passkeys, Google and Apple."
            action={canOpenEmployees ? { label: 'Go to employees', onPress: () => router.push('/m/employee') } : undefined}
          />
        ) : (
          <ForbiddenState action={{ label: 'Go back', onPress: leave }} />
        )}
      </Group>
    </Screen>
  );
}
