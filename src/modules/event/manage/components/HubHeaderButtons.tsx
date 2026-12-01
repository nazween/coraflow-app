import React from 'react';

import { useCan } from '@/lib/modules';
import { GlassButton } from '@/ui';

import { useGo } from '../../hooks';
import { MANAGE_ROUTE } from '../keys';

/**
 * The "Manage" button in the navigation bar of the upcoming events (EVT-09). Only a person with `event.create` (the Human Resources
 * department, or the role Admin or HOD; not Super Admin) gets it. The screen mounts this for everybody who can see the list, so the
 * check is here and the button draws nothing for anybody else.
 */
export function HubHeaderButtons() {
  const canCreate = useCan('event.create');
  const go = useGo();
  if (!canCreate) return null;
  return (
    <GlassButton
      testID="event-manage-button"
      label="Manage"
      accessibilityHint="Opens the events you can manage"
      onPress={() => go(MANAGE_ROUTE)}
    />
  );
}
