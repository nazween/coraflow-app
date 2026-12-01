/**
 * Gallery entries for the display components. The dev gallery (F-APP-11) lists every stories array; each story renders
 * inside the gallery's ThemeProvider, so it shows in light and dark. The people are made up.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/ui/primitives/Text';
import type { Story } from '@/ui/primitives/stories';
import { useTheme } from '@/ui/theme';

import { Avatar, type AvatarSize, type AvatarTone } from './Avatar';
import { IconCircle, type IconCircleTone } from './IconCircle';
import { Pill, type PillTone } from './Pill';

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.sm, marginBottom: theme.space.xl }}>
      <Text role="caption" tone="muted">
        {title}
      </Text>
      {children}
    </View>
  );
}

const CIRCLE_TONES: IconCircleTone[] = ['sand', 'sky', 'fill', 'teal'];
const PILLS: { tone: PillTone; icon: 'check' | 'clock' | 'alert' | 'circle-dash' | 'x-circle' | 'people'; label: string }[] = [
  { tone: 'teal', icon: 'check', label: 'Connected' },
  { tone: 'sky', icon: 'clock', label: 'Pending' },
  { tone: 'grey', icon: 'circle-dash', label: 'Not set up' },
  { tone: 'coral', icon: 'alert', label: 'Near limit' },
  { tone: 'danger', icon: 'x-circle', label: 'Offline' },
  { tone: 'lagoon', icon: 'people', label: '3 devices' },
];
const SIZES: AvatarSize[] = [44, 64, 76];
const AVATAR_TONES: AvatarTone[] = ['sky', 'pink', 'teal', 'sand'];

function IconCircleStory() {
  return (
    <View>
      <Block title="Tones, 36 pt">
        <View style={styles.wrap}>
          {CIRCLE_TONES.map((tone) => (
            <View key={tone} style={styles.cell}>
              <IconCircle icon="exit" tone={tone} />
              <Text role="caption" tone="muted">
                {tone}
              </Text>
            </View>
          ))}
        </View>
      </Block>
      <Block title="Large, 52 pt (empty states)">
        <View style={styles.wrap}>
          {CIRCLE_TONES.map((tone) => (
            <View key={tone} style={styles.cell}>
              <IconCircle icon="check-circle" tone={tone} size="lg" />
              <Text role="caption" tone="muted">
                {tone}
              </Text>
            </View>
          ))}
        </View>
      </Block>
    </View>
  );
}

function PillStory() {
  return (
    <Block title="Every pill is an icon and a word">
      <View style={styles.wrap}>
        {PILLS.map(({ tone, icon, label }) => (
          <Pill key={tone} tone={tone} icon={icon} label={label} />
        ))}
      </View>
    </Block>
  );
}

function AvatarStory() {
  return (
    <View>
      <Block title="Sizes 44, 64 and 76 with initials">
        <View style={styles.wrap}>
          {SIZES.map((size) => (
            <Avatar key={size} size={size} name="Alex Example" />
          ))}
        </View>
      </Block>
      <Block title="Tones, picked from the name or given">
        <View style={styles.wrap}>
          {AVATAR_TONES.map((tone) => (
            <Avatar key={tone} tone={tone} name="Sam Sample" />
          ))}
          <Avatar name="Robin Test" />
          <Avatar name="Kim Demo" />
        </View>
      </Block>
      <Block title="Ring (own profile)">
        <View style={styles.wrap}>
          {SIZES.map((size) => (
            <Avatar key={size} size={size} name="Alex Example" ring />
          ))}
        </View>
      </Block>
      <Block title="No name, and a picture that does not load">
        <View style={styles.wrap}>
          <Avatar />
          <Avatar name="Robin Test" uri="https://invalid.example/none.jpg" />
        </View>
      </Block>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 },
  cell: { alignItems: 'center', gap: 6 },
});

export const stories: Story[] = [
  { id: 'display-icon-circle', title: 'IconCircle', render: () => <IconCircleStory /> },
  { id: 'display-pill', title: 'Pill', render: () => <PillStory /> },
  { id: 'display-avatar', title: 'Avatar', render: () => <AvatarStory /> },
];
