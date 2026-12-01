import React from 'react';

import { getRegistry } from '@/lib/modules/installed';
import { Card, Group, Row } from '@/ui';

import { AccessGate, Frame, go } from '../components/Frame';
import { useOverview } from '../hooks';
import { generalSubtitle } from '../subtitles';

/** The website's page for changing your own password. The module that maps it (Profile, wave A) says where it lives in the app. */
export const PASSWORD_WEB_PATH = '/change/password';

export const DEPARTMENTS_ROUTE = '/m/department';

/**
 * General (SET-02): the two things the website's General tab holds that the app has a screen for. Departments opens the
 * Departments module by route; My password opens whatever screen a module maps the website's password page to, and the row
 * is not drawn when none does. There is no Designations row (decision D7: the website has no data for it any more).
 */
export function GeneralScreen() {
  return (
    <AccessGate title="General">
      <General />
    </AccessGate>
  );
}

function General() {
  const overview = useOverview();
  // Asked when the screen draws, not at import: the registry reads the generated list of modules.
  const passwordRoute = getRegistry().resolveWebUrl(PASSWORD_WEB_PATH);
  const summary = overview.data;

  return (
    <Frame testID="general-screen" title="General" onRefresh={() => overview.refetch()}>
      <Group footer="Changes apply to the portal and to CoraFlow, for everyone.">
        <Card testID="general-list">
          <Row
            testID="general-departments"
            icon="building"
            title="Departments"
            subtitle={summary ? generalSubtitle(summary) : undefined}
            chevron
            onPress={() => go(DEPARTMENTS_ROUTE)}
            accessibilityHint="Opens the department list"
          />
          {passwordRoute ? (
            <Row
              testID="general-password"
              icon="asterisk"
              title="My password"
              subtitle="Change the password you sign in with"
              chevron
              onPress={() => go(passwordRoute)}
              accessibilityHint="Opens the change password screen"
            />
          ) : null}
        </Card>
      </Group>
    </Frame>
  );
}
