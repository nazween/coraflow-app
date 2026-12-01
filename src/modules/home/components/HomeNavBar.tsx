import React, { useEffect, useState } from 'react';
import { useAnimatedReaction } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { NAV_BAR_THRESHOLD, NavBar, ThemeProvider, useScreenScroll, useSky, useTheme, type NavBarProps } from '@/ui';
import { duration, parseColor, relativeLuminance, type ColorSchemeName } from '@/ui/theme';

/**
 * The colour scheme whose text reads on a sky: the light scheme's dark text on the bright morning and midday skies, the
 * dark scheme's light text on the evening one. It follows the sky's own ink (dark teal or white), so it needs no table.
 */
export function schemeForInk(ink: string): ColorSchemeName {
  return relativeLuminance(parseColor(ink)) > 0.5 ? 'dark' : 'light';
}

/**
 * The bar of the Home screen. Over the sky (at the top, and while the page is pulled down) the title and the bell are drawn
 * in the colour scheme that reads on that sky, whatever scheme the app is in: the page colour is behind the bar only once the
 * glass fades in, so until then dark text would sit on the purple evening sky and light text on the pale morning one. The
 * moment the content scrolls past the bar's threshold the bar takes the app's own scheme, which is the one the glass is made
 * of, so the glass is never drawn (not even while it fades in) in the sky's scheme. On the way back to the top the app's
 * scheme holds until the glass has faded out, and only then does the ink go back to the sky's.
 *
 * It is the standard NavBar in every other respect (the same title, the same bell, the same touches); only the scheme of its
 * subtree changes, so nothing remounts when it flips.
 */
export function HomeNavBar(props: NavBarProps) {
  const { scheme: appScheme, reduceMotion, reduceTransparency } = useTheme();
  const { ink } = useSky();
  const scrollY = useScreenScroll()?.scrollY;

  // The content is past the point where the glass bar shows.
  const [past, setPast] = useState(false);
  useAnimatedReaction(
    () => (scrollY === undefined ? false : scrollY.value > NAV_BAR_THRESHOLD),
    (now, previous) => {
      if (now !== previous) scheduleOnRN(setPast, now);
    },
  );

  // The glass takes `duration.fade` to leave. `glass` follows `past` one fade later, so on the way back to the top the
  // app's scheme holds while the glass fades out, and the glass is never drawn in the sky's scheme. On the way down the
  // switch is immediate (`past`), for the same reason.
  const [glass, setGlass] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGlass(past), duration.fade);
    return () => clearTimeout(timer);
  }, [past]);

  const scheme = past || glass ? appScheme : schemeForInk(ink);
  return (
    <ThemeProvider scheme={scheme} reduceMotion={reduceMotion} reduceTransparency={reduceTransparency}>
      <NavBar {...props} />
    </ThemeProvider>
  );
}
