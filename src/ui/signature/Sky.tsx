import React, { createContext, useContext, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { useScreenScroll } from '@/ui/layout/Screen';
import { Text, type TextProps } from '@/ui/primitives/Text';
import { SKY_METRICS, skyFor, useTheme, type SkyName, type SkyPalette } from '@/ui/theme';

import { SkyArt } from './SkyArt';
import { greetingFor, maldivesDateLabel } from './skyGeometry';
import { useSkyClock } from './useSkyState';

/** The side padding of the greeting (the mockup's ".greet": 104 20 0). */
const GREETING_SIDE = 20;
/** The greeting never starts closer than this to the bottom of the nav bar above it. */
const NAV_GAP = 4;
/**
 * How far a greeting line may shrink to stay on its lines. The sky is a fixed 344 pt and the content under it starts
 * 22 pt up from its bottom, so at the largest text sizes a long name must not push the greeting past that: the date
 * keeps to one line, "Good morning,
<name>" to two and the line under it to one.
 */
const TITLE_MIN_SCALE = 0.6;
const LINE_MIN_SCALE = 0.75;

export interface SkyState {
  /** The sky that is showing. */
  name: SkyName;
  palette: SkyPalette;
  /** The greeting's text colour for this sky: dark teal on the bright skies, white on the evening one. */
  ink: string;
  /** The clock the sky follows (the phone's, looked at each minute). */
  now: Date;
}

const SkyContext = createContext<SkyState | null>(null);

/**
 * The sky around the caller: its name, palette and ink. Inside a Sky it is that sky's state. Outside one it follows
 * the clock itself, so a screen that shows a time-of-day accent without the picture gets the same answer.
 */
export function useSky(): SkyState {
  const inside = useContext(SkyContext);
  const theme = useTheme();
  const now = useSkyClock(inside === null);
  return useMemo(() => {
    if (inside !== null) return inside;
    const name = skyFor(now);
    return { name, palette: theme.sky[name], ink: theme.sky[name].ink, now };
  }, [inside, now, theme.sky]);
}

export interface SkyProps {
  /** A fixed sky instead of the phone's clock. For the gallery and tests: the app never sets it. */
  name?: SkyName;
  /** The greeting. It sits over the sky, 104 pt from the top (or under the nav bar if that is lower). */
  children?: React.ReactNode;
  /**
   * Draw up under the NavBar of the Screen around it, so the bar floats over the sky (default). Turn it off to
   * start the sky at the top of the content instead.
   */
  underNavBar?: boolean;
  /** Placement: margins. The height is always 344. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The Home header: a 344 pt illustration with three skies (morning, midday, evening) that follows the phone's clock in
 * Maldives time, re-checked every minute and when the app returns to the foreground. A change cross-fades over 1.2 s
 * while the sun glides to its place; under Reduce Motion it is instant and nothing moves. The picture is decorative
 * and hidden from screen readers; the children (the greeting) are not.
 *
 *   <Sky>
 *     <SkyGreeting name="Alex" line="Front Office, 07:00 to 16:00" lineIcon="clock" />
 *   </Sky>
 *
 * The greeting's ink comes from the sky (useSky().ink, or SkyText), not from the colour scheme: the sky is an
 * illustration and looks the same in light and dark, except that the sea fades into the screen's background.
 */
export function Sky({ name: fixed, children, underNavBar = true, style, testID = 'sky' }: SkyProps) {
  const theme = useTheme();
  const now = useSkyClock(fixed === undefined);
  const name = fixed ?? skyFor(now);
  const palette = theme.sky[name];
  const screen = useScreenScroll();
  const navHeight = underNavBar ? (screen?.navHeight ?? 0) : 0;
  const [width, setWidth] = useState<number>(SKY_METRICS.referenceWidth);

  const onLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    if (next > 0) setWidth((current) => (Math.abs(current - next) < 0.5 ? current : next));
  };

  const state = useMemo<SkyState>(() => ({ name, palette, ink: palette.ink, now }), [name, palette, now]);

  return (
    <SkyContext.Provider value={state}>
      <View testID={testID} style={[{ height: SKY_METRICS.totalHeight, marginTop: -navHeight }, style]}>
        <View
          testID="sky-art"
          pointerEvents="none"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onLayout={onLayout}
          style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
        >
          <SkyArt name={name} width={width} />
        </View>
        <View testID="sky-greeting" style={{ paddingTop: Math.max(SKY_METRICS.greetingTop, navHeight + NAV_GAP), paddingHorizontal: GREETING_SIDE }}>
          {children}
        </View>
      </View>
    </SkyContext.Provider>
  );
}

/** Text in the ink of the sky it sits on. Takes everything Text does; `tone` is ignored. */
export function SkyText({ style, ...rest }: TextProps) {
  const { ink } = useSky();
  return <Text {...rest} style={[{ color: ink }, style]} />;
}

export interface SkyGreetingProps {
  /** The first name: "Good morning," then the name on the next line. */
  name: string;
  /** The line under the name ("Front Office, 07:00 to 16:00"). */
  line?: string;
  /** A small icon before the line. */
  lineIcon?: IconName;
  /** Shown instead of the clock's date: for the gallery and tests. */
  date?: Date;
}

/**
 * The greeting of the mockup's Home: the date, "Good morning, <name>" in 34 pt Quiche Sans, and a line with a small
 * icon. The date is the clock's, in Maldives time, and turns over at midnight. The words come from the sky that is
 * showing: morning, afternoon or evening. Each part keeps to its lines (a long name shrinks rather than wrapping), so the
 * greeting stays inside the 344 pt sky at every text size.
 */
export function SkyGreeting({ name, line, lineIcon, date }: SkyGreetingProps) {
  const sky = useSky();
  return (
    <View testID="sky-greeting-text">
      <SkyText role="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={LINE_MIN_SCALE} style={{ letterSpacing: 0.15 }}>
        {maldivesDateLabel(date ?? sky.now)}
      </SkyText>
      <SkyText role="largeTitle" accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={TITLE_MIN_SCALE} style={{ marginTop: 8 }}>
        {`${greetingFor(sky.name)},\n${name}`}
      </SkyText>
      {line ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
          {lineIcon ? <Icon name={lineIcon} size={17} color={sky.ink} /> : null}
          <SkyText role="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={LINE_MIN_SCALE} style={{ flexShrink: 1 }}>
            {line}
          </SkyText>
        </View>
      ) : null}
    </View>
  );
}
