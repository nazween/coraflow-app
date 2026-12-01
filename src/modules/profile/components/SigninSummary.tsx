import React from 'react';

import type { SigninState } from '@/lib/auth';
import { Card, Pill, Row } from '@/ui';

import { signinRows, type SigninRowKey } from './format';

export interface SigninSummaryProps {
  /** The `signin` block of the cached `GET /me`. */
  signin: SigninState;
  /** A row was pressed. Password opens the change-password screen; every other row opens Sign-in and security (task A-APP-41). */
  onOpen: (key: SigninRowKey) => void;
}

/**
 * "How you sign in" (mockup phone 8): Password, PIN, Passkeys, Google and Apple as one row each, with the state as an icon and a
 * word. It is built from the `me` the app already holds, so it shows at once and offline. A method the account may not use
 * (`null` in the answer, or a PIN that is `unavailable`) has no row, so a shared account sees Password alone.
 */
export function SigninSummary({ signin, onOpen }: SigninSummaryProps) {
  const rows = signinRows(signin);
  return (
    <Card testID="signin-summary">
      {rows.map((row) => (
        <Row
          key={row.key}
          testID={`signin-row-${row.key}`}
          icon={row.icon}
          title={row.title}
          subtitle={row.subtitle}
          trailing={row.pill ? <Pill label={row.pill.label} icon={row.pill.icon} tone={row.pill.tone} /> : undefined}
          onPress={() => onOpen(row.key)}
          accessibilityLabel={row.pill ? `${row.title}, ${row.pill.label}. ${row.subtitle}` : `${row.title}. ${row.subtitle}`}
        />
      ))}
    </Card>
  );
}
