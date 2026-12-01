import React from 'react';
import { Linking } from 'react-native';

import { Card, Row, toast } from '@/ui';

import { whenOnline } from './hooks';

export interface LegalRowsProps {
  /** The two web pages from `GET /me/profile`, or null while the profile has not been read (the rows then wait). */
  links: { privacyPolicy: string | null; deleteAccount: string | null } | null;
}

/** Opens a page of the website in the phone's own browser. A failure is a toast, never a crash. */
export async function openWebPage(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch {
    toast({ message: "Couldn't open that page. Try again.", tone: 'danger' });
  }
}

/**
 * "Privacy policy" and "Delete my account" (AUTH-19). Both are pages of the website: the app only opens them, in the system browser,
 * from the addresses the portal sends with the profile. Until the profile has been read, and offline for the first time, the
 * rows are dimmed. A page needs a connection, so a press offline says "Needs a connection".
 */
export function LegalRows({ links }: LegalRowsProps) {
  const open = (url: string | null | undefined) => {
    if (!url) return;
    whenOnline(() => void openWebPage(url));
  };

  return (
    <Card testID="legal-rows">
      <Row
        testID="privacy-policy-row"
        icon="shield"
        title="Privacy policy"
        subtitle="Opens in your browser"
        disabled={!links?.privacyPolicy}
        onPress={() => open(links?.privacyPolicy)}
        accessibilityRole="link"
      />
      <Row
        testID="delete-account-row"
        icon="x-circle"
        iconTone="sand"
        title="Delete my account"
        subtitle="Opens in your browser"
        destructive
        disabled={!links?.deleteAccount}
        onPress={() => open(links?.deleteAccount)}
        accessibilityRole="link"
      />
    </Card>
  );
}
