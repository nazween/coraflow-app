import React from 'react';
import { Image, Platform, ScrollView, StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/ui/Icon';
import { PressableScale } from '@/ui/primitives/PressableScale';
import { Text } from '@/ui/primitives/Text';
import { ThemeProvider, useTheme } from '@/ui/theme';

import { METRICS, WEB, footerText } from '../brand';
import { BrandBackdrop } from './BrandBackdrop';

const LOGO = require('../../../../assets/images/ccm-logo-white.png');
/** The logo file's own proportions (640 by 587). */
const LOGO_RATIO = 640 / 587;

/** A button at one end of the bar over the gradient: a back arrow, or "Sign out". */
export interface BrandAction {
  /** What a screen reader says (and the words of a button that has no icon). */
  label: string;
  icon?: IconName;
  onPress: () => void;
  testID?: string;
}

export interface BrandFrameProps {
  children: React.ReactNode;
  /** The bar's left end: a back button. The forced screens leave it out, so they cannot be dismissed. */
  leading?: BrandAction;
  /** The bar's right end ("Sign out"). */
  trailing?: BrandAction;
  /** Less padding inside the card, for a keypad that is nearly as wide as the card. */
  snug?: boolean;
  testID?: string;
}

/** A glass-white pill or circle over the gradient, black ink: 44 pt or more, so it is easy to hit and holds 4.5:1. */
function BarButton({ action }: { action: BrandAction }) {
  return (
    <PressableScale
      testID={action.testID}
      accessibilityRole="button"
      accessibilityLabel={action.label}
      onPress={action.onPress}
      style={[styles.barButton, action.icon ? styles.barCircle : styles.barPill]}
    >
      {action.icon ? (
        <Icon name={action.icon} size={22} color={WEB.ink} strokeWidth="strong" />
      ) : (
        <Text role="subhead" style={{ color: WEB.ink }}>
          {action.label}
        </Text>
      )}
    </PressableScale>
  );
}

/**
 * Everything the card is drawn with is the website's, in light colours: inside the white card the kit's text and
 * controls must read dark on white whatever the phone's scheme, so the card holds a light theme of its own. It keeps
 * the Reduce Motion and Reduce Transparency settings of the real one.
 */
function LightScheme({ children }: { children: React.ReactNode }) {
  const outer = useTheme();
  return (
    <ThemeProvider scheme="light" reduceMotion={outer.reduceMotion} reduceTransparency={outer.reduceTransparency}>
      {children}
    </ThemeProvider>
  );
}

/**
 * The page of every sign-in screen (the website's sign-in page): the white logo centred over a white rounded card, with
 * the copyright line at the foot of the card, over the brand gradient.
 *
 * The gradient is the first and lowest child of this frame, filling the whole screen (under the status bar and the home
 * indicator, since the frame is the screen's root and the layout has no header). Nothing opaque lies above it but the card
 * and the two small buttons of the bar, and the frame itself has no background. It is drawn here, in every screen, and not
 * once behind the (auth) stack: the native stack paints its container above anything behind it (see `BrandBackdrop`).
 *
 * It scrolls, so a small phone or the largest text size can always reach the button, and it moves up with the
 * keyboard. The card stays at most 448 pt wide (an iPad shows a card, not a stretched page). Safe areas are kept.
 * The bar at the top is only there when a screen gives it a button.
 */
export function BrandFrame({ children, leading, trailing, snug = false, testID }: BrandFrameProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width > 480;
  const short = height < 700;
  const logoHeight = short ? 72 : METRICS.logoHeight;
  const hasBar = Boolean(leading || trailing);

  const cardPadding = wide
    ? { paddingHorizontal: 32, paddingVertical: 32 }
    : { paddingHorizontal: snug ? 8 : METRICS.cardPaddingX, paddingVertical: METRICS.cardPaddingY };

  return (
    <View testID={testID} style={styles.flex}>
      <BrandBackdrop />
      <StatusBar barStyle="dark-content" />
      {hasBar ? (
        <View testID={testID ? `${testID}-bar` : undefined} style={[styles.bar, { paddingTop: insets.top + 4, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
          <View style={styles.barSlot}>{leading ? <BarButton action={leading} /> : null}</View>
          <View style={[styles.barSlot, styles.barEnd]}>{trailing ? <BarButton action={trailing} /> : null}</View>
        </View>
      ) : null}
      <ScrollView
        testID={testID ? `${testID}-scroll` : undefined}
        style={styles.flex}
        keyboardShouldPersistTaps="handled"
        // iOS lifts the content over the keyboard and scrolls the field being typed into into view.
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: hasBar ? 8 : insets.top + 16,
            paddingBottom: insets.bottom + 16,
            paddingLeft: insets.left + METRICS.pagePadding,
            paddingRight: insets.right + METRICS.pagePadding,
          },
        ]}
      >
        <View testID={testID ? `${testID}-column` : undefined} style={styles.column}>
          <View style={[styles.logoShadow, { marginBottom: short ? 16 : 28 }]}>
            <Image
              testID={testID ? `${testID}-logo` : undefined}
              source={LOGO}
              accessibilityRole="image"
              accessibilityLabel="Cora Cora Maldives"
              resizeMode="contain"
              style={{ height: logoHeight, width: logoHeight * LOGO_RATIO }}
            />
          </View>
          <View testID={testID ? `${testID}-card` : undefined} style={[styles.card, cardPadding]}>
            <LightScheme>
              {children}
              <Text role="caption" style={[styles.footer, { color: WEB.muted }]}>
                {footerText()}
              </Text>
            </LightScheme>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 4 },
  barSlot: { flex: 1, flexDirection: 'row', minHeight: METRICS.hit },
  barEnd: { justifyContent: 'flex-end' },
  barButton: { minHeight: METRICS.hit, minWidth: METRICS.hit, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.85)' },
  barCircle: { width: METRICS.hit, borderRadius: METRICS.hit / 2 },
  barPill: { paddingHorizontal: 16, borderRadius: METRICS.hit / 2 },
  content: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  // The white mark lifts off the coral and pink with a soft shadow that follows its own outline (iOS; Android has none). It
  // sits on a clear wrapper, not on the Image: iOS clips an Image to its box (its base style is overflow hidden), which would
  // cut the shadow off in straight lines; a wrapper with no background casts the shadow of the logo's drawn pixels, unclipped.
  logoShadow: { shadowColor: WEB.shadow, shadowOpacity: 0.22, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  column: { width: '100%', maxWidth: METRICS.cardMaxWidth, alignItems: 'center' },
  card: {
    alignSelf: 'stretch',
    backgroundColor: WEB.white,
    borderRadius: METRICS.cardRadius,
    shadowColor: WEB.shadow,
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  footer: { marginTop: 24, textAlign: 'center' },
});
