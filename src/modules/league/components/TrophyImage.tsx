import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { PortalImage } from '@/lib/api';
import { Icon, useTheme } from '@/ui';

export interface TrophyImageProps {
  /** The trophy picture the editors uploaded: a file on the portal, loaded with the person's bearer. Null shows the trophy icon. */
  uri: string | null;
  width: number;
  height: number;
  /** Called once the picture has loaded or failed, and at once when there is none. The poster waits on it. */
  onSettled?: () => void;
  /** The colour of the trophy icon that stands in for a missing picture. Default: the theme's coral ink. */
  color?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The tournament trophy. The picture is a file on the portal, which serves files to signed-in people only, so it is loaded with
 * expo-image and the person's bearer; with no picture, or when it fails to load, the trophy icon stands in. Decoration: the heading beside it says what it is.
 */
export function TrophyImage({ uri, width, height, onSettled, color: iconColor, style, testID = 'trophy-image' }: TrophyImageProps) {
  const { color } = useTheme();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const picture = uri !== null && uri !== '' && failedUri !== uri ? uri : null;

  const latest = useRef(onSettled);
  useEffect(() => {
    latest.current = onSettled;
  });
  const none = uri === null || uri === '';
  useEffect(() => {
    if (none) latest.current?.();
  }, [none]);

  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      {picture !== null ? (
        <PortalImage
          testID={`${testID}-picture`}
          uri={picture}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          onLoad={() => latest.current?.()}
          onError={() => {
            setFailedUri(uri);
            latest.current?.();
          }}
        />
      ) : (
        <Icon name="trophy" size={Math.round(Math.min(width, height) * 0.7)} color={iconColor ?? color.coralInk} />
      )}
    </View>
  );
}
