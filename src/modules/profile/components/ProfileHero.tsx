import React, { useState } from 'react';
import { View } from 'react-native';

import { Avatar, Icon, PressableScale, Skeleton, Spinner, Text, haptic, toast, useTheme } from '@/ui';

import { copyText } from './copyText';
import { PhotoAction, useAvatarUpload } from './PhotoAction';

export interface ProfileHeroProps {
  name: string;
  staffId: string;
  /** "Front Office Manager · Front Office". */
  line: string;
  avatarUrl: string | null;
  /** Offline: the camera button is dimmed. */
  offline?: boolean;
}

/**
 * The top of the full profile (mockup phone 13): the photo with its ring and the camera button, the name, the staff ID that copies
 * when it is tapped, and the position and department. No sky here; the hero is an avatar, a name and an ID.
 *
 * It draws from the cached `me` until the profile has been read, so it never shows a hole. A photo on its way dims the avatar and
 * shows a spinner over it.
 */
export function ProfileHero({ name, staffId, line, avatarUrl, offline = false }: ProfileHeroProps) {
  const { color, space } = useTheme();
  const { uploading, choose } = useAvatarUpload();
  const [copied, setCopied] = useState(false);

  const copyId = async () => {
    const result = await copyText(staffId);
    if (result === 'copied') {
      haptic('success');
      toast({ message: 'Employee ID copied' });
      setCopied(true);
    } else if (result === 'failed') {
      toast({ message: "Couldn't copy the ID.", tone: 'danger' });
    }
    // 'shared': the system share sheet is open and the person picks "Copy" there; nothing is claimed.
  };

  return (
    <View testID="profile-hero" style={{ alignItems: 'center', paddingHorizontal: space.xl, paddingBottom: space.xl, gap: 4 }}>
      <View style={{ padding: 10 }}>
        <View>
          <View style={{ opacity: uploading ? 0.5 : 1 }}>
            <Avatar name={name} uri={avatarUrl} size={76} ring />
          </View>
          {uploading ? (
            <View
              testID="photo-uploading"
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel="Uploading your photo"
              style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }}
            >
              <Spinner size={28} />
            </View>
          ) : null}
          <View style={{ position: 'absolute', right: -10, bottom: -10 }}>
            <PhotoAction uploading={uploading} disabled={offline} onChoose={(source) => void choose(source)} />
          </View>
        </View>
      </View>

      <Text role="title" tone="lagoon" accessibilityRole="header" style={{ textAlign: 'center', marginTop: space.xs }}>
        {name}
      </Text>

      <PressableScale
        testID="copy-staff-id"
        accessibilityRole="button"
        accessibilityLabel={`Employee ID ${staffId}. Copy.`}
        onPress={() => void copyId()}
        style={{ minHeight: space.hit, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md }}
      >
        <Icon name="idcard" size={16} color={color.muted} />
        <Text role="subhead" tone="lagoon" tabular>
          {staffId}
        </Text>
        <Icon name={copied ? 'check' : 'copy'} size={16} color={color.muted} />
      </PressableScale>

      {line ? (
        <Text role="subhead" tone="muted" style={{ textAlign: 'center' }}>
          {line}
        </Text>
      ) : null}
    </View>
  );
}

/** The hero while nothing is known: a round placeholder, a name bar and an ID bar (the mockup's 76 pt, 200 x 28 and 90 x 14). */
export function ProfileHeroSkeleton() {
  const { space } = useTheme();
  return (
    <View
      testID="profile-hero-skeleton"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading your profile"
      accessibilityState={{ busy: true }}
      style={{ alignItems: 'center', paddingHorizontal: space.xl, paddingBottom: space.xl, paddingTop: 10, gap: 12 }}
    >
      <Skeleton circle height={76} />
      <Skeleton width={200} height={28} />
      <Skeleton width={90} height={14} />
    </View>
  );
}
