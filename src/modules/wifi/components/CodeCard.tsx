import React from 'react';
import { View } from 'react-native';

import { Banner, Button, Card, Skeleton, Text, useTheme } from '@/ui';

import type { WifiCodeView } from '../types';
import { CodeLine } from './CodeLine';
import { NeedsConnection } from './NeedsConnection';
import { UpdatingNote } from './UpdatingNote';

export interface CodeCardProps {
  /** The code to draw, or null when there is none (no code yet, or the first one is still being made). */
  view: WifiCodeView | null;
  /** Ten dots instead of the code. */
  hidden: boolean;
  onToggleHidden: () => void;
  /** "Changed 3 days ago · 3 resets left today", or '' to leave the line out. */
  meta: string;
  /** A reset is being applied: the old code is dimmed, the note shows, and Copy is disabled. */
  updating: boolean;
  /** The fast checks stopped and the reset is still not applied. */
  takingLonger: boolean;
  /** The last reset failed: the danger banner with "Try again". */
  failed: boolean;
  onTryAgain: () => void;
  /** Reading the code needs no connection, but "Try again" does. */
  offline: boolean;
  /** "Copy code" just worked: the label reads "Copied" with a tick. */
  copied: boolean;
  onCopy: () => void;
  /** A new code has just landed: its parts rise one after another. */
  rise: boolean;
  /** Their staff ID, which is their WiFi login until they make a code, for the "No personal code yet" card. */
  staffId?: string | null;
  /** "Create my code" (a person with no code). Shown instead of the code when `view` is null and nothing is being made. */
  onCreate?: () => void;
  creating?: boolean;
}

/** The card's own padding, from ".wf-code": 20 above, 16 at the sides and below. */
const PAD_TOP = 20;
const PAD_SIDE = 16;

/**
 * The code card of the WiFi screen (mockup phone 11): "YOUR CODE", the code, the meta line, and two buttons: Copy code (it works
 * while the code is hidden, and offline) and Show / Hide (icon and word). While a reset is applied the code is dimmed and the
 * note says so; when the last reset failed a danger banner offers "Try again". With no code it says so and offers "Create my code".
 */
export function CodeCard({
  view,
  hidden,
  onToggleHidden,
  meta,
  updating,
  takingLonger,
  failed,
  onTryAgain,
  offline,
  copied,
  onCopy,
  rise,
  staffId,
  onCreate,
  creating = false,
}: CodeCardProps) {
  const { space } = useTheme();
  const noCode = view === null && !updating;

  return (
    <Card testID="wifi-code-card">
      <View style={{ paddingTop: PAD_TOP, paddingHorizontal: PAD_SIDE, paddingBottom: space.lg, alignItems: 'center' }}>
        <Text role="caption" tone="muted" style={{ letterSpacing: 0.65, marginBottom: space.md }}>
          YOUR CODE
        </Text>

        {noCode ? (
          <View style={{ alignSelf: 'stretch', alignItems: 'center', gap: space.sm }}>
            <Text role="title2" tone="lagoon" style={{ textAlign: 'center' }}>
              No personal code yet
            </Text>
            <Text role="subhead" tone="muted" style={{ textAlign: 'center', marginBottom: space.md }}>
              {staffId
                ? `Your WiFi login is still your staff ID, ${staffId}.`
                : 'Your WiFi login is still your staff ID.'}
            </Text>
            {failed ? <FailedBanner onTryAgain={onTryAgain} offline={offline} hasOldCode={false} /> : null}
            <NeedsConnection offline={offline} style={{ alignSelf: 'stretch' }}>
              <Button
                testID="wifi-create"
                label="Create my code"
                block
                loading={creating}
                loadingLabel="Creating…"
                disabled={offline}
                onPress={onCreate}
              />
            </NeedsConnection>
          </View>
        ) : (
          <>
            {view !== null ? <CodeLine parts={view.parts} hidden={hidden} dimmed={updating} rise={rise} /> : null}

            {updating ? (
              <View style={{ alignSelf: 'stretch', marginTop: space.md }}>
                <UpdatingNote hasOldCode={view !== null} takingLonger={takingLonger} />
              </View>
            ) : meta !== '' ? (
              <Text role="caption" tone="muted" style={{ marginTop: space.sm, marginBottom: space.lg, textAlign: 'center' }}>
                {meta}
              </Text>
            ) : null}

            {failed && !updating ? (
              <View style={{ alignSelf: 'stretch', marginBottom: space.lg }}>
                <FailedBanner onTryAgain={onTryAgain} offline={offline} hasOldCode={view !== null} />
              </View>
            ) : null}

            {view !== null ? (
              <View style={{ alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                <Button
                  testID="wifi-copy"
                  label={copied ? 'Copied' : 'Copy code'}
                  icon={copied ? 'check' : 'copy'}
                  disabled={updating}
                  onPress={onCopy}
                  style={{ flexGrow: 1, flexBasis: 150 }}
                />
                <Button
                  testID="wifi-toggle"
                  label={hidden ? 'Show' : 'Hide'}
                  icon={hidden ? 'eye' : 'eye-off'}
                  variant="secondary"
                  accessibilityLabel={hidden ? 'Show code' : 'Hide code'}
                  onPress={onToggleHidden}
                />
              </View>
            ) : null}
          </>
        )}
      </View>
    </Card>
  );
}

function FailedBanner({ onTryAgain, offline, hasOldCode }: { onTryAgain: () => void; offline: boolean; hasOldCode: boolean }) {
  return (
    <View style={{ alignSelf: 'stretch' }}>
      <NeedsConnection offline={offline}>
        <Banner
          testID="wifi-failed"
          tone="danger"
          title="The last reset didn't go through"
          message={hasOldCode ? 'Your old code still works. Try again or contact IT.' : 'Try again or contact IT.'}
          action={{ label: 'Try again', onPress: onTryAgain, disabled: offline }}
        />
      </NeedsConnection>
    </View>
  );
}

/** The loading look of the card: the same eyebrow, a 220 x 40 code line, a 150 x 12 meta line and the two buttons' height. */
export function CodeCardSkeleton() {
  const { space } = useTheme();
  return (
    <Card testID="wifi-code-skeleton">
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Loading"
        accessibilityState={{ busy: true }}
        style={{ paddingTop: PAD_TOP, paddingHorizontal: PAD_SIDE, paddingBottom: space.lg, alignItems: 'center' }}
      >
        <Skeleton width={80} height={13} />
        <View style={{ height: space.md }} />
        <Skeleton width={220} height={40} />
        <View style={{ height: space.md + 2 }} />
        <Skeleton width={150} height={12} />
        <View style={{ height: space.lg }} />
        <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 10 }}>
          <Skeleton height={54} radius={27} style={{ flex: 1 }} />
          <Skeleton width={96} height={54} radius={27} />
        </View>
      </View>
    </Card>
  );
}
