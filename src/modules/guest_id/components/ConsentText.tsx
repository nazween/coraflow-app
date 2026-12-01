import React from 'react';
import { View } from 'react-native';

import { Card, Text, useTheme } from '@/ui';

/**
 * The terms a person accepts before a phone is registered for Guest ID. The words are those of the website's registration page
 * (the portal records the consent with the registration), so the app and the website ask for the same agreement.
 */
export const CONSENT_POINTS: readonly { title: string; body: string }[] = [
  {
    title: 'Confidentiality',
    body: 'All guest information in this system, including names, photographs, room numbers, nationalities, VIP status and travel details, is strictly confidential and belongs to Cora Cora Maldives.',
  },
  {
    title: 'Authorized use only',
    body: 'I will only look at guest information for legitimate work that is part of my assigned duties.',
  },
  {
    title: 'No unauthorized sharing',
    body: 'I will not copy, screenshot, photograph, print, download, forward or share any guest information with anyone who is not authorized, inside or outside the company.',
  },
  {
    title: 'Device security',
    body: 'I am responsible for the security of this phone. I will not let anyone else use it to see guest information, and I will lock it when I leave it alone.',
  },
  {
    title: 'Access monitoring',
    body: 'I understand that all access to guest information is logged and may be audited, and that unusual access will be investigated.',
  },
  {
    title: 'Compliance',
    body: 'I will follow all data protection laws that apply, including the Maldives Data Protection Act, and the company policies on guest privacy.',
  },
  {
    title: 'Reporting',
    body: 'I will report any suspected data breach, unauthorized access or security incident to the IT Department at once.',
  },
  {
    title: 'Consequences',
    body: 'I understand that breaking this agreement may lead to losing access straight away, disciplinary action up to ending my employment, and legal responsibility.',
  },
];

/** The agreement, one numbered paragraph per point, on a padded card. */
export function ConsentText() {
  const { space } = useTheme();
  return (
    <Card padded testID="guest-id-consent">
      <View style={{ gap: space.md }}>
        <Text role="caption" tone="muted" accessibilityRole="header">
          Guest information access agreement
        </Text>
        <Text role="subhead">By registering this phone for Guest ID, I agree to the following.</Text>
        {CONSENT_POINTS.map((point, index) => (
          <Text key={point.title} role="subhead" tone="muted">
            <Text role="subhead" tone="lagoon">
              {`${index + 1}. ${point.title}. `}
            </Text>
            {point.body}
          </Text>
        ))}
        <Text role="caption" tone="muted">
          Your agreement is recorded with the time, your account and this phone.
        </Text>
      </View>
    </Card>
  );
}
