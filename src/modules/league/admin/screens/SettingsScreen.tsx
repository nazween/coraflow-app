import React from 'react';

import { AdminFrame, type AdminView } from '../components/AdminFrame';
import { ReseedSection } from '../components/ReseedSection';
import { TieBreakSection } from '../components/TieBreakSection';
import { TiesSection } from '../components/TiesSection';
import { useOverrideFlow } from '../components/useOverrideFlow';
import { ADMIN_ROUTES } from '../hooks';

/**
 * `/m/league/admin/settings` (NL-09 to NL-11): the order of the tie-breakers, the teams that are level, and the reseed of the
 * knockout. The first two can ask for a reason once the knockout has begun (409 `override_required`), through one reason sheet
 * that the screen owns; the reseed always asks for one.
 */
export function SettingsScreen() {
  return (
    <AdminFrame testID="league-admin-settings" title="Tie-breaks and reseed" backTo={ADMIN_ROUTES.menu}>
      {(view) => <SettingsBody view={view} />}
    </AdminFrame>
  );
}

function SettingsBody({ view }: { view: AdminView }) {
  const flow = useOverrideFlow();
  return (
    <>
      <TieBreakSection view={view} write={flow.write} busy={flow.busy} />
      <TiesSection view={view} write={flow.write} busy={flow.busy} />
      <ReseedSection view={view} busy={flow.busy} />
      {flow.sheet}
    </>
  );
}
