import React from 'react';
import { View } from 'react-native';

import { Avatar, Card, Icon, PressableScale, Skeleton, Text, useTheme } from '@/ui';

export interface NameCardProps {
  name: string;
  staffId: string;
  /** "Front Office · Head of Department". */
  line: string;
  avatarUrl: string | null;
  /** Opens the full profile. */
  onPress: () => void;
  testID?: string;
}

/**
 * The name card at the top of the Me tab (mockup phone 8): the photo with its ring, the name, the staff ID and the department and
 * role. The whole card is one button that opens the full profile. The photo is decoration here (the name is next to it), so the
 * card is read once: "Name, ID. Opens your full profile."
 */
export function NameCard({ name, staffId, line, avatarUrl, onPress, testID = 'name-card' }: NameCardProps) {
  const { color, space } = useTheme();
  return (
    <Card>
      <PressableScale
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${staffId}. Opens your full profile.`}
        onPress={onPress}
        // The card changes colour while it is held, as a row does; it does not shrink.
        scaleTo={1}
        pressedOpacity={1}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          padding: space.md,
          minHeight: 88,
          backgroundColor: pressed ? color.pressed : undefined,
        })}
      >
        <Avatar name={name} uri={avatarUrl} size={64} ring />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="title2" tone="lagoon" numberOfLines={2}>
            {name}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="idcard" size={16} color={color.muted} />
            <Text role="subhead" tone="lagoon" tabular>
              {staffId}
            </Text>
          </View>
          {line ? (
            <Text role="subhead" tone="muted">
              {line}
            </Text>
          ) : null}
        </View>
        <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
      </PressableScale>
    </Card>
  );
}

/** The name card while there is no person yet: the same footprint, so nothing jumps when it arrives. */
export function NameCardSkeleton() {
  const { space } = useTheme();
  return (
    <Card>
      <View
        testID="name-card-skeleton"
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Loading"
        accessibilityState={{ busy: true }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, minHeight: 88 }}
      >
        <Skeleton circle height={64} />
        <View style={{ flex: 1, gap: 8 }}>
          <Skeleton width="60%" height={20} />
          <Skeleton width="30%" height={14} />
          <Skeleton width="50%" height={14} />
        </View>
      </View>
    </Card>
  );
}
