import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';

import { Skeleton, Text, useTheme } from '@/ui';

import { photoSource } from '../api';
import { getDeviceSecret } from '../deviceSecret';

export interface GuestPhotoProps {
  /** The person's staff ID: where the device secret is kept. */
  staffId: string | null;
  /** The path the photo record carries, or null when the guest has no photo on file. */
  filepath: string | null;
  /** The photo records have not arrived yet: show the placeholder, not "no photo". */
  pending?: boolean;
  /** The guest's name, for the screen reader. */
  name: string;
  testID?: string;
}

interface Source {
  uri: string;
  headers: Record<string, string>;
}

/** The photo box has one height in every state (loading, shown, missing), so nothing jumps when the picture arrives. */
const PHOTO_HEIGHT = 240;

/**
 * One guest's ID photo. The portal serves it behind the person's sign-in and the device header, so it is loaded by expo-image
 * with `{uri, headers}` (the headers come from `authHeaders`, task D-APP-00) and `cachePolicy="none"`: nothing is written to the
 * disk cache, and the picture goes when the sheet closes. A guest without a photo, or a photo that fails to load, shows a plain
 * note instead of a broken picture.
 */
export function GuestPhoto({ staffId, filepath, name, pending = false, testID = 'guest-photo' }: GuestPhotoProps) {
  const { color, radius, space } = useTheme();
  // What was found for one path. A result that belongs to another path is ignored, so a new photo starts from nothing.
  const [result, setResult] = useState<{ path: string; source: Source | null } | null>(null);

  useEffect(() => {
    let alive = true;
    if (filepath === null) return undefined;
    (async () => {
      try {
        const secret = await getDeviceSecret(staffId);
        if (secret === null) throw new Error('no device secret');
        const next = await photoSource(secret, filepath);
        if (alive) setResult({ path: filepath, source: next });
      } catch {
        if (alive) setResult({ path: filepath, source: null });
      }
    })();
    return () => {
      alive = false;
    };
  }, [staffId, filepath]);

  const current = result !== null && result.path === filepath ? result : null;
  const source = current?.source ?? null;
  const failed = current !== null && current.source === null;

  const box = { width: '100%' as const, height: PHOTO_HEIGHT, borderRadius: radius.card, overflow: 'hidden' as const };

  if (pending) {
    return <Skeleton testID={`${testID}-loading`} height={PHOTO_HEIGHT} radius={radius.card} />;
  }

  if (filepath === null || failed) {
    return (
      <View
        testID={`${testID}-missing`}
        style={[box, { backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center', padding: space.lg }]}
      >
        <Text role="subhead" tone="muted" style={{ textAlign: 'center' }}>
          {filepath === null ? 'No ID photo on file' : 'This photo is not available'}
        </Text>
      </View>
    );
  }

  if (source === null) {
    return <Skeleton testID={`${testID}-loading`} height={PHOTO_HEIGHT} radius={radius.card} />;
  }

  return (
    <Image
      testID={testID}
      source={source}
      cachePolicy="none"
      contentFit="contain"
      accessibilityLabel={`ID photo of ${name || 'the guest'}`}
      onError={() => setResult({ path: filepath, source: null })}
      style={[box, { backgroundColor: color.fill }]}
    />
  );
}
