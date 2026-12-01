import React from 'react';

import { Sky, SkyGreeting, type IconName, type SkyName } from '@/ui';

export interface GreetingProps {
  /** The first name. "Good morning," (or afternoon, evening: the sky's, from Maldives time) comes before it. */
  name: string;
  /** The line under the name: "Admin · Resort-wide", or the department. Left out while it is not known. */
  line?: string;
  lineIcon?: IconName | null;
  /** A fixed sky for the gallery and tests; the app follows the clock. */
  skyName?: SkyName;
}

/**
 * The Home header: the sky, which follows Maldives time (the mockup's manual time switch does not exist in the app), with
 * the date, "Good morning|afternoon|evening, <first name>" and the role line on it. The date and the words come from the
 * sky's own clock, so they turn over at the right minute.
 */
export function Greeting({ name, line, lineIcon, skyName }: GreetingProps) {
  return (
    <Sky name={skyName} testID="home-sky">
      <SkyGreeting name={name} line={line === '' ? undefined : line} lineIcon={lineIcon ?? undefined} />
    </Sky>
  );
}
