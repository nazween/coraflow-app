import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Button,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Screen,
  SkeletonRow,
  Text,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { FlagHeadersProvider, useFlagHeaders } from '../components/FlagHeaders';
import { POSTER_WIDTH, Poster } from '../components/Poster';
import { isForbiddenError, useGoBack, useLeagueState } from '../hooks';
import { buildPoster, isPosterType, type PosterType } from '../posterModel';
import { sharePoster } from '../posterShare';
import type { LeagueState } from '../schemas';

/** Where Back goes when nothing is under this screen: the league. */
const LEAGUE = '/m/league';

/**
 * How long the Share button waits for the pictures. After this it is enabled anyway: a picture that has not loaded by then
 * shows the team code instead of the flag, which the poster is built to do.
 */
export const IMAGE_WAIT_MS = 10_000;

const NOTHING_SETTLED: ReadonlySet<string> = new Set();

/** The poster is about this much taller than wide until the real height is measured. */
const ESTIMATED_RATIO = 1.45;

export interface PosterScreenProps {
  /** The route's `[type]`: `fixtures` or `knockout`. Anything else shows the "not found" state. */
  type: string | undefined;
}

const TITLES: Record<PosterType, string> = { fixtures: 'Fixtures poster', knockout: 'Knockout poster' };

interface FrameProps {
  navBar: React.ReactElement;
  showOffline: boolean;
  children: React.ReactNode;
  /** Drawn after the Screen, outside its scroll view: the off-screen poster that is captured. */
  overlay?: React.ReactNode;
}

/** The screen around every state: the bar, the offline banner and the content, and the capture view beside the scroll view. */
function Frame({ navBar, showOffline, children, overlay }: FrameProps) {
  const { space } = useTheme();
  return (
    <>
      <Screen testID="poster-screen" navBar={navBar}>
        <Group>
          <View style={{ gap: space.md }}>
            {showOffline ? <OfflineBanner status="offline" /> : null}
            {children}
          </View>
        </Group>
      </Screen>
      {overlay}
    </>
  );
}

/**
 * `/m/league/poster/<fixtures|knockout>` (NL-02, decision D11): a poster drawn on the phone from the league state, to share as
 * a picture. The poster is a view 1080 points wide, drawn off screen for the capture and again, scaled down, as the preview.
 * The Share button stays off until every flag and the trophy have loaded (or failed, which shows the team code), then it
 * takes a picture of the view with Skia's `makeImageFromView`, saves it as a PNG in the cache folder and opens the share sheet.
 */
export function PosterScreen({ type }: PosterScreenProps) {
  const poster = isPosterType(type) ? type : null;
  const allowed = useCan('league.access');
  const online = useIsOnline();
  const goBack = useGoBack(LEAGUE);
  const query = useLeagueState({ enabled: allowed && poster !== null });
  const state = query.data?.data;

  const forbidden = !allowed || (state === undefined && query.isError && isForbiddenError(query.error));
  const navBar = (
    <NavBar
      testID="poster-nav"
      title={poster ? TITLES[poster] : 'Poster'}
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
    />
  );
  const showOffline = !online && !forbidden;

  if (!forbidden && poster !== null && state !== undefined) {
    return (
      <FlagHeadersProvider>
        <PosterReady state={state} type={poster} navBar={navBar} showOffline={showOffline} />
      </FlagHeadersProvider>
    );
  }

  let body: React.ReactNode;
  if (forbidden) {
    body = <ForbiddenState testID="poster-forbidden" />;
  } else if (poster === null) {
    body = (
      <EmptyState
        testID="poster-not-found"
        icon="search"
        tone="fill"
        title="We can't find that poster"
        message="Posters are the match fixtures and the knockout stage."
        action={{ label: 'Go back', onPress: goBack }}
      />
    );
  } else if (query.isError) {
    body = (
      <ErrorState
        testID="poster-error"
        title="Couldn't load the league"
        error={query.error as ErrorLike}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else if (query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, so say so instead of a skeleton that never ends.
    body = (
      <ErrorState
        testID="poster-offline-empty"
        title="Couldn't load the league"
        error={{ code: 'network', status: 0 }}
        onRetry={() => void query.refetch()}
        retrying={false}
      />
    );
  } else {
    body = <SkeletonRow testID="poster-skeleton" count={3} leading="none" lines={2} card />;
  }

  return (
    <Frame navBar={navBar} showOffline={showOffline}>
      {body}
    </Frame>
  );
}

interface PosterReadyProps {
  state: LeagueState;
  type: PosterType;
  navBar: React.ReactElement;
  showOffline: boolean;
}

/** The preview, the Share button with its waiting rule, and the off-screen view that is captured. */
function PosterReady({ state, type, navBar, showOffline }: PosterReadyProps) {
  const { space, radius, color } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const headers = useFlagHeaders();
  const model = useMemo(() => buildPoster(state, type), [state, type]);
  const captureRef = useRef<View>(null);
  const alive = useRef(true);
  // The pictures that have loaded or failed, for one set of pictures (`imageSignature`). A new state that changes a flag or
  // the trophy starts a new set: the capture copy is drawn again (its `key`) and the wait starts over.
  const signature = model.imageSignature;
  const [settled, setSettled] = useState<{ signature: string; keys: ReadonlySet<string> }>(() => ({ signature, keys: new Set() }));
  const [waitedFor, setWaitedFor] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [posterHeight, setPosterHeight] = useState(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setWaitedFor(signature), IMAGE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [signature]);

  // Bound to its set of pictures: the capture copy is remounted with each new set, so a late answer of an old picture
  // never counts for the new one.
  const onImageSettled = useCallback(
    (key: string) => {
      setSettled((previous) => {
        if (previous.signature !== signature) return { signature, keys: new Set([key]) };
        return previous.keys.has(key) ? previous : { signature, keys: new Set(previous.keys).add(key) };
      });
    },
    [signature],
  );

  const settledKeys: ReadonlySet<string> = settled.signature === signature ? settled.keys : NOTHING_SETTLED;
  const imagesReady = headers !== null && model.imageKeys.every((key) => settledKeys.has(key));
  const ready = imagesReady || waitedFor === signature;

  const share = async () => {
    if (sharing || !ready) return;
    setSharing(true);
    try {
      const result = await sharePoster(captureRef, model.fileName, model.title);
      if (result === 'unavailable') toast({ message: "Sharing isn't available on this phone.", tone: 'info' });
    } catch {
      haptic('error');
      toast({ message: "Couldn't make the poster. Try again.", tone: 'danger' });
    } finally {
      if (alive.current) setSharing(false);
    }
  };

  // The preview is the poster scaled to the width of the screen: a 1080 wide view inside a box of the scaled size.
  const previewWidth = Math.max(0, windowWidth - space.gutter * 2);
  const scale = previewWidth / POSTER_WIDTH;
  const height = posterHeight > 0 ? posterHeight : POSTER_WIDTH * ESTIMATED_RATIO;

  const capture = (
    <View
      testID="poster-capture-host"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setPosterHeight(event.nativeEvent.layout.height)}
      style={{ position: 'absolute', top: 0, left: -(POSTER_WIDTH + space.gutter * 2), width: POSTER_WIDTH }}
    >
      <Poster key={signature} ref={captureRef} model={model} onImageSettled={onImageSettled} testID="poster-capture" />
    </View>
  );

  return (
    <Frame navBar={navBar} showOffline={showOffline} overlay={capture}>
      <View
        testID="poster-preview"
        accessible
        accessibilityRole="image"
        accessibilityLabel={model.summary}
        style={{
          width: previewWidth,
          height: height * scale,
          overflow: 'hidden',
          borderRadius: radius.card,
          backgroundColor: color.fill,
        }}
      >
        <View
          testID="poster-preview-scaled"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, top: 0, width: POSTER_WIDTH, transform: [{ scale }], transformOrigin: 'top left' }}
        >
          <Poster model={model} testID="poster-preview-poster" />
        </View>
      </View>

      <Button
        testID="poster-share"
        variant="primary"
        icon="share"
        label="Share poster"
        loading={sharing}
        loadingLabel="Making the picture"
        disabled={!ready}
        onPress={() => void share()}
        block
      />
      {!ready ? (
        <Text role="caption" tone="muted" accessibilityLiveRegion="polite" testID="poster-waiting" style={{ textAlign: 'center' }}>
          Loading the flags and the trophy…
        </Text>
      ) : null}
    </Frame>
  );
}
