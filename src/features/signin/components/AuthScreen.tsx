import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/ui/primitives/Text';

import { WEB } from '../brand';
import { BrandFrame, type BrandAction } from './BrandFrame';

export interface AuthScreenProps {
  /** The card's title ("Welcome back"). It is the screen's header for a screen reader. */
  title: string;
  /** The muted line under it. */
  subtitle?: string;
  /** Something above the title inside the card (the PIN screen's avatar). */
  above?: React.ReactNode;
  /** Centres the title and the subtitle (the PIN screen). */
  centered?: boolean;
  /** The bar's left end: usually a back button. Forced screens leave it out, so they cannot be dismissed. */
  leading?: BrandAction;
  /** The bar's right end. */
  trailing?: BrandAction;
  /** Less padding inside the card, for a keypad that is nearly as wide as the card. */
  snug?: boolean;
  children: React.ReactNode;
  testID?: string;
}

/**
 * The frame of a sign-in screen: the website's sign-in page (white logo, white card, copyright line) over the gradient
 * BrandFrame draws, with the card's title and the line under it. Inside the card the kit's text and controls read dark on
 * white in both colour schemes. The content scrolls and rises with the keyboard.
 */
export function AuthScreen({ title, subtitle, above, centered = false, leading, trailing, snug, children, testID }: AuthScreenProps) {
  return (
    <BrandFrame testID={testID} leading={leading} trailing={trailing} snug={snug}>
      {above}
      <View style={styles.header}>
        <Text role="title2" accessibilityRole="header" style={[styles.title, centered ? styles.centered : null]}>
          {title}
        </Text>
        {subtitle ? (
          <Text role="subhead" style={[styles.subtitle, centered ? styles.centered : null]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {children}
    </BrandFrame>
  );
}

const styles = StyleSheet.create({
  header: { marginBottom: 24 },
  title: { color: WEB.ink },
  subtitle: { color: WEB.muted, marginTop: 4 },
  centered: { textAlign: 'center' },
});
