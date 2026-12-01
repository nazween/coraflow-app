import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';

import { isApiError } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatTime } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Card,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  Screen,
  Text,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
  type SheetProps,
} from '@/ui';

import { useApproverPane } from '../admin/useApproverPane';
import { ActionsCard } from '../components/ActionsCard';
import { CodeCard, CodeCardSkeleton } from '../components/CodeCard';
import { DevicesCard, DevicesCardSkeleton } from '../components/DevicesCard';
import { RequestSheet } from '../components/RequestSheet';
import { COPIED_MS, NETWORK_NAME, WIFI_ACCESS_CAP, WIFI_CODE_STARTS_HIDDEN } from '../constants';
import { copyText } from '../copy';
import { changedAgo, metaLine, updatedLabel } from '../format';
import { useNow } from '../useNow';
import { useWifi } from '../useWifi';
import { useWifiActions } from './useWifiActions';

/** The staff view (default) or the approver's pane (task A-APP-51 fills it in through `paneContent`). */
export type WifiPane = 'mine' | 'requests';

export interface WifiScreenProps {
  /**
   * A node under the title: the approver's "My WiFi / Requests" control (task A-APP-51). Without it nothing is drawn, and the
   * screen is the staff view.
   */
  headerControl?: React.ReactNode;
  /** Which pane is shown. Default "mine", the staff view. Any other value shows `paneContent` instead of the staff view. */
  pane?: WifiPane;
  /** What the other panes show. The staff view does not use it. */
  paneContent?: React.ReactNode;
}

/** A pending_sync that ended: a first code, a new code, or the same code (a change that kept it, such as a higher device limit). */
interface Landing {
  count: number;
  kind: 'first' | 'new' | 'same';
}

/** Back to where the screen was opened from; with nothing under it (a link or a push), to the Home tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/home');
}

/**
 * WiFi access (WIFI-01 to WIFI-04, mockup phone 11): my code, the devices on it, sign a device out, ask for another, reset.
 *
 * The code starts hidden (ten dots; `WIFI_CODE_STARTS_HIDDEN`) and Copy works while it is hidden. After a reset the new code is
 * shown and its parts rise one after another. The state is read again every 60 s while the screen is in front, every 5 s (for
 * at most 2 minutes) while a reset is being applied, on a change notice and on pull to refresh, and never in the background.
 *
 * Offline, the last code kept on this phone is shown ("your code as saved at 09:12") and can be copied; every action says
 * "Needs a connection". Pushed `/m/` screens have no global banner, so this screen draws its own.
 */
export function WifiScreen(props: WifiScreenProps = {}) {
  const canAccess = useCan(WIFI_ACCESS_CAP);
  const online = useIsOnline();
  const staffId = useMe()?.user.staff_id ?? null;
  const { space } = useTheme();

  const wifi = useWifi({ poll: true, enabled: canAccess });
  const actions = useWifiActions(wifi);

  // The approver's control and Requests pane (task A-APP-51) come in through the props above. A person without `wifi.admin` gets
  // nothing from it, so for them the screen is the staff view, as before. A caller's own props win.
  const approver = useApproverPane(wifi);
  const headerControl = props.headerControl ?? approver.headerControl;
  const pane: WifiPane = props.pane ?? approver.pane ?? 'mine';
  const paneContent = props.paneContent ?? approver.paneContent;
  const { state, query, codeView } = wifi;

  const [hidden, setHidden] = useState(WIFI_CODE_STARTS_HIDDEN);
  const [copied, setCopied] = useState(false);
  const [rising, setRising] = useState(false);
  const [landing, setLanding] = useState<Landing>({ count: 0, kind: 'new' });
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const [seenStatus, setSeenStatus] = useState<string | undefined>(undefined);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetOpener, setSheetOpener] = useState<SheetProps['opener']>(undefined);

  // --- copy ---------------------------------------------------------------------------------------------------------------

  const mounted = useRef(true);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  const code = codeView?.code;
  const onCopy = useCallback(async () => {
    if (!code) return;
    const result = await copyText(code);
    if (!mounted.current) return;
    if (result === 'copied') {
      haptic('success');
      toast({ message: 'Code copied' });
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => {
        if (mounted.current) setCopied(false);
      }, COPIED_MS);
    } else if (result === 'failed') {
      toast({ message: "Couldn't copy the code.", tone: 'danger' });
    }
    // 'shared': the system share sheet is open and the person picks "Copy" there; nothing is claimed.
  }, [code]);

  // --- a new code lands ---------------------------------------------------------------------------------------------------

  // After a reset (or "Create my code") the new code is shown, because the person just asked for it, and its parts rise. The
  // portal also says pending_sync for changes that keep the code (an approved device request raises the device limit; an
  // approver's MAC lock), so the code seen when the status turned pending_sync is remembered, and the code is shown only when the
  // one that lands differs from it. This is worked out while rendering from the status that was seen last (the pattern for "when
  // a value changes"); the haptic and the toast follow in an effect.
  const status = state?.status;
  const currentCode = state?.hasCode ? state.code : null;
  if (status !== seenStatus) {
    setSeenStatus(status);
    if (status === 'pending_sync') setPendingFrom(currentCode);
    if (seenStatus === 'pending_sync' && status === 'active') {
      const changed = currentCode !== null && currentCode !== pendingFrom;
      if (changed) {
        setHidden(false);
        setRising(true);
      }
      const kind: Landing['kind'] = !changed ? 'same' : pendingFrom === null ? 'first' : 'new';
      setLanding((last) => ({ count: last.count + 1, kind }));
    }
  }
  useEffect(() => {
    if (landing.count === 0) return;
    if (landing.kind === 'same') {
      // Nothing new to show: the code stays as the person left it (hidden or not).
      toast({ message: 'Your WiFi is up to date' });
      return;
    }
    haptic('success');
    toast({ message: landing.kind === 'first' ? 'Your WiFi code is ready' : 'Your new WiFi code is ready' });
    // The parts have risen by now: a later Show or Hide is a plain cross-fade.
    const timer = setTimeout(() => setRising(false), 1200);
    return () => clearTimeout(timer);
  }, [landing]);

  // --- what to show -------------------------------------------------------------------------------------------------------

  const now = useNow();
  const serverRefused = isApiError(query.error) && (query.error.isForbidden() || query.error.isNotFound());
  const forbidden = !canAccess || (state === undefined && serverRefused);
  const live = state !== undefined;
  const savedView = !live && codeView?.source === 'saved' ? codeView : null;
  const waiting = !live && query.fetchStatus === 'paused';
  const failedToLoad = !live && query.isError;
  const refresh = () => void wifi.refresh();

  const navBar = (
    <NavBar
      testID="wifi-nav"
      title="WiFi access"
      largeTitle
      subtitle={`Network “${NETWORK_NAME}” · your own code`}
      leading={{ icon: 'chev-l', label: 'Back', onPress: leave }}
    />
  );

  // The connection banner: offline, or online but the read failed and an older code is on screen.
  const asOf = codeView?.asOf ?? null;
  const asOfText = asOf !== null ? formatTime(asOf) : '';
  let banner: React.ReactNode = null;
  if (!forbidden && !online) {
    banner = (
      <Banner
        testID="wifi-offline"
        tone="warn"
        icon="cloud-off"
        title={codeView && asOfText ? `Offline · your code as saved at ${asOfText}` : 'Offline · changes need a connection'}
        message="Tap to try again"
        onPress={refresh}
      />
    );
  } else if (!forbidden && savedView && failedToLoad) {
    banner = (
      <Banner
        testID="wifi-stale"
        tone="warn"
        icon="alert"
        title={asOfText ? `Couldn’t refresh · your code as saved at ${asOfText}` : 'Couldn’t refresh'}
        message="Tap to try again"
        onPress={refresh}
      />
    );
  }

  const codeCard = (view: typeof codeView, options: { saved: boolean }) => (
    <CodeCard
      view={view}
      hidden={hidden}
      onToggleHidden={() => {
        haptic('selection');
        setHidden((value) => !value);
      }}
      meta={
        options.saved || !state
          ? changedAgo(view?.rotatedAt, now)
          : metaLine(state.rotatedAt, state.resets.left, now)
      }
      updating={!options.saved && state?.status === 'pending_sync'}
      takingLonger={wifi.waitExpired}
      failed={!options.saved && state?.status === 'failed'}
      // With a code, trying again is a reset (every device is signed out, one of the day's resets is spent): it asks first. A
      // failed status can also come from a change the person never confirmed (a device-limit change, an approver's reset).
      onTryAgain={view !== null ? () => actions.resetWithConfirm() : actions.resetNow}
      offline={!online || options.saved}
      copied={copied}
      onCopy={() => void onCopy()}
      rise={rising}
      staffId={staffId}
      onCreate={actions.resetNow}
      creating={actions.resetting && !options.saved}
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (pane !== 'mine') {
    body = paneContent ?? null;
  } else if (state) {
    body = (
      <>
        <Group>{codeCard(codeView, { saved: false })}</Group>
        {state.hasCode ? (
          <>
            <DevicesCard
              state={state}
              offline={!online}
              now={now}
              refreshLabel={updatedLabel(query.dataUpdatedAt, query.isFetching, now)}
              onRefresh={refresh}
              onSignOut={actions.signOut}
            />
            <ActionsCard
              state={state}
              offline={!online}
              updating={state.status === 'pending_sync'}
              resetting={actions.resetting}
              now={now}
              onRequest={(opener) => {
                if (!online) return;
                setSheetOpener(opener);
                setSheetOpen(true);
              }}
              onReset={actions.resetWithConfirm}
            />
          </>
        ) : null}
        <RequestSheet
          visible={sheetOpen}
          limit={state.deviceLimit}
          max={state.maxDevices}
          opener={sheetOpener}
          onClose={() => setSheetOpen(false)}
          onSent={(answer) => {
            setSheetOpen(false);
            actions.requestSent(answer);
          }}
          onRefused={() => {
            setSheetOpen(false);
            actions.refresh();
          }}
        />
      </>
    );
  } else if (savedView && (waiting || failedToLoad || !online)) {
    // Nothing from the server yet, and no connection or a failed read: the code kept on this phone, and nothing else to do.
    body = (
      <>
        <Group>{codeCard(savedView, { saved: true })}</Group>
        <Group>
          <Card padded testID="wifi-saved-note">
            <Text role="subhead" tone="muted">
              Devices and requests need a connection. They show here when you are back online.
            </Text>
          </Card>
        </Group>
      </>
    );
  } else if ((failedToLoad || waiting) && wifi.saved !== undefined) {
    // Only once the phone's own copy has been looked for: until then the secure-store read may still find a code to show.
    body = (
      <Group>
        <ErrorState
          testID="wifi-error"
          title="Couldn't load WiFi access"
          error={waiting && !failedToLoad ? { code: 'network', status: 0 } : (query.error as ErrorLike)}
          onRetry={refresh}
          retrying={query.isFetching && !waiting}
        />
      </Group>
    );
  } else {
    body = (
      <View testID="wifi-loading">
        <Group>
          <CodeCardSkeleton />
        </Group>
        <DevicesCardSkeleton />
      </View>
    );
  }

  return (
    <Screen testID="wifi-screen" navBar={navBar} onRefresh={forbidden ? undefined : () => wifi.refresh()}>
      {headerControl ? <View style={{ marginHorizontal: space.gutter, marginBottom: space.md }}>{headerControl}</View> : null}
      {banner ? <Group>{banner}</Group> : null}
      {body}
    </Screen>
  );
}
