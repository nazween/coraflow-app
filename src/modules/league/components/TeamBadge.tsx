import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';

import { portalImageSourceWith } from '@/lib/api';
import { Text, useTheme } from '@/ui';

import type { LeagueTeam } from '../schemas';
import { useFlagHeaders } from './FlagHeaders';

/** From this size up the team code is drawn in a larger role. */
const LARGE_FROM = 48;

type Picked = { kind: 'flag' | 'logo'; uri: string };

/**
 * What image a team has to show. A flag is a v1 URL; a logo is a public file the editors upload. `prefer: 'logo'` uses the
 * logo when there is one and the flag otherwise; `prefer: 'flag'` never shows a logo, because a team with no country shows
 * its code rather than a guess.
 */
function pickImage(team: LeagueTeam | null | undefined, prefer: 'flag' | 'logo'): Picked | null {
  if (!team) return null;
  if (prefer === 'logo' && team.logo_url?.trim()) return { kind: 'logo', uri: team.logo_url };
  if (team.flag_url?.trim()) return { kind: 'flag', uri: team.flag_url };
  return null;
}

export interface TeamBadgeProps {
  /** The team. `null` or `undefined` (a side that is not decided) draws a "?" circle. */
  team: LeagueTeam | null | undefined;
  /** The diameter in points. Default 40. */
  size?: number;
  /** `flag` (default) shows the country flag; `logo` shows the team's own logo, and the flag when it has none. */
  prefer?: 'flag' | 'logo';
  /**
   * The headers of a flag request. Left out, they come from the nearest `FlagHeadersProvider`. Pass them here inside a sheet,
   * where that context does not reach. `null` means "not known yet": the code shows until they are.
   */
  headers?: Record<string, string> | null;
  /** Called once the image has loaded or has failed, and at once for a team with nothing to load. The poster waits on it. */
  onSettled?: () => void;
  /** Makes the badge a labelled image for a screen reader. Without it the badge is decoration: the name beside it is read. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A team's flag or logo in a circle, with the team code under it. The code is what shows while the image loads, what shows
 * when the team has no image, and what stays when the image fails to load.
 *
 * A flag or a logo is loaded with expo-image as `{uri, headers}` (the headers carry the bearer, see `FlagHeadersProvider`) when it
 * is on the portal, and as `{uri}` with no header anywhere else. Exported through `shared.ts` for the editor screens.
 */
export function TeamBadge({
  team,
  size = 40,
  prefer = 'flag',
  headers,
  onSettled,
  accessibilityLabel,
  style,
  testID = 'team-badge',
}: TeamBadgeProps) {
  const { color } = useTheme();
  const fromContext = useFlagHeaders();
  const flagHeaders = headers === undefined ? fromContext : headers;

  const wanted = pickImage(team, prefer);
  // A picture on the portal needs the bearer (a flag is a v1 URL, a logo is a file that the portal serves to signed-in people
  // only); one anywhere else is loaded as it is, so the token never leaves for another host. A path on the portal is made absolute.
  const source = wanted === null ? null : portalImageSourceWith(wanted.uri, flagHeaders);
  // A picture on the portal cannot load before its headers are known; until then the code shows and nothing has settled.
  const image = wanted !== null && source !== null ? wanted : null;
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const failed = image !== null && failedUri === image.uri;

  const latest = useRef(onSettled);
  useEffect(() => {
    latest.current = onSettled;
  });
  const nothingToLoad = wanted === null;
  useEffect(() => {
    if (nothingToLoad) latest.current?.();
  }, [nothingToLoad]);

  const code = team ? team.code || '?' : '?';
  const decorative = accessibilityLabel === undefined;

  return (
    <View
      testID={testID}
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : 'image'}
      accessibilityLabel={accessibilityLabel}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'yes'}
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.fill,
        },
        style,
      ]}
    >
      <Text role={size >= LARGE_FROM ? 'callout' : 'caption'} tone="lagoon" maxFontSizeMultiplier={1.2} testID={`${testID}-code`}>
        {code}
      </Text>
      {image !== null && !failed ? (
        <Image
          testID={`${testID}-image`}
          source={source}
          style={StyleSheet.absoluteFill}
          contentFit={image.kind === 'flag' ? 'cover' : 'contain'}
          onLoad={() => latest.current?.()}
          onError={() => {
            setFailedUri(image.uri);
            latest.current?.();
          }}
        />
      ) : null}
    </View>
  );
}
