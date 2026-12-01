import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';

import { Skeleton, Text, useTheme } from '@/ui';

import { signatureSource, type SignatureOf } from '../../api';

export interface SignatureImageProps {
  sheetId: number;
  which: SignatureOf;
  /** Whose signature it is, for a screen reader ("Signature of Test Person"). */
  name: string;
  /** Changes when the picture was replaced (the owner signed again), so it is loaded again. */
  version?: number;
  testID?: string;
}

interface Source {
  uri: string;
  headers: Record<string, string>;
}

const BOX_HEIGHT = 96;

/** The picture is black ink on a transparent background (what the server stores), so it sits on white paper in both colour schemes, as on the printed sheet. */
const PAPER = '#FFFFFF';

/**
 * One signature of a sheet. The portal serves the picture behind the person's sign-in, so expo-image loads it with the bearer token
 * (`headers`, from `authHeaders`) and `cachePolicy="none"`: nothing is written to the disk cache, and the picture goes with the screen.
 * A picture that cannot be loaded shows a plain note, never a broken image.
 */
export function SignatureImage({ sheetId, which, name, version = 0, testID }: SignatureImageProps) {
  const { color, radius, space } = useTheme();
  const [state, setState] = useState<{ key: string; source: Source | null } | null>(null);
  const key = `${sheetId}:${which}:${version}`;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const source = await signatureSource(sheetId, which);
        if (alive) setState({ key, source });
      } catch {
        if (alive) setState({ key, source: null });
      }
    })();
    return () => {
      alive = false;
    };
  }, [sheetId, which, key]);

  const current = state !== null && state.key === key ? state : null;
  const box = { width: '100%' as const, height: BOX_HEIGHT, borderRadius: radius.field, overflow: 'hidden' as const, backgroundColor: PAPER };
  const label = `${which === 'hod' ? 'HOD signature' : 'Signature'} of ${name || 'the staff member'}`;

  if (current === null) return <Skeleton testID={testID ? `${testID}-loading` : undefined} height={BOX_HEIGHT} radius={radius.field} />;
  if (current.source === null) {
    return (
      <View testID={testID ? `${testID}-missing` : undefined} style={[box, { backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center', padding: space.md }]}>
        <Text role="subhead" tone="muted" style={{ textAlign: 'center' }}>
          This signature is not available
        </Text>
      </View>
    );
  }
  return (
    <Image
      testID={testID}
      key={key}
      source={current.source}
      cachePolicy="none"
      contentFit="contain"
      accessibilityLabel={label}
      onError={() => setState({ key, source: null })}
      style={box}
    />
  );
}
