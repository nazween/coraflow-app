import React from 'react';

import { Group, NavBar, Screen } from '@/ui';

export interface StateFrameProps {
  title: string;
  onBack: () => void;
  testID: string;
  children?: React.ReactNode;
}

/**
 * A plain screen with a Back button for the moments before a form or a list has anything to show: no access, a request that is
 * missing. The routes of this module have no tab bar, so every state carries its own way out.
 */
export function StateFrame({ title, onBack, testID, children }: StateFrameProps) {
  return (
    <Screen testID={testID} navBar={<NavBar title={title} leading={{ icon: 'chev-l', label: 'Back', onPress: onBack }} />}>
      <Group>{children}</Group>
    </Screen>
  );
}
