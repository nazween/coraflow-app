import React from 'react';

import { getRegistry } from '@/lib/modules/installed';

import { EndShiftDock } from './EndShiftButton';
import { TabPlaceholder, type FilledSlot } from './TabPlaceholder';

/**
 * The body of one of the four tabs a module may fill. It renders whatever the registry holds for the slot, or the
 * "Coming in this build soon" placeholder, so module tasks never edit the tab files. On a shared phone Home and Me carry
 * the End shift button over the bottom of the screen.
 */
export function TabRoute({ slot }: { slot: FilledSlot }) {
  // The registry answers the same component reference each time (a manifest's own constant), so nothing is created here.
  const Component = getRegistry().tabComponent(slot);
  return (
    <>
      {/* eslint-disable-next-line react-hooks/static-components */}
      {Component ? <Component /> : <TabPlaceholder slot={slot} />}
      {slot === 'home' || slot === 'me' ? <EndShiftDock /> : null}
    </>
  );
}
