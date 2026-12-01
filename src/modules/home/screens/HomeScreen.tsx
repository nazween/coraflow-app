import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import type Animated from 'react-native-reanimated';

import { isApiError } from '@/lib/api';
import { refreshMe, useIsSharedDevice, useMe } from '@/lib/auth';
import { formatTime } from '@/lib/format';
import { getRegistry } from '@/lib/modules/installed';
import {
  ErrorState,
  ForbiddenState,
  Group,
  SKY_BODY_OVERLAP,
  Screen,
  TAB_BAR_CLEARANCE,
  errorSentence,
  toast,
  useTheme,
  type ErrorLike,
  type NavBarAction,
  type ScreenEdge,
} from '@/ui';

import {
  dismissPrompt,
  firstNameOf,
  isInstalledModule,
  layoutQuickActions,
  orderAfterDrag,
  routeOf,
  visibleCards,
  visibleNeedsYou,
} from '../api';
import { CardsGrid } from '../components/CardsGrid';
import { FeedHighlight } from '../components/FeedHighlight';
import { Greeting } from '../components/Greeting';
import { HomeNavBar } from '../components/HomeNavBar';
import { HomeScroller } from '../components/HomeScroller';
import { HomeSkeleton } from '../components/HomeSkeleton';
import { NeedsYouSection } from '../components/NeedsYouSection';
import { PromptCard } from '../components/PromptCard';
import { QuickActionsGrid } from '../components/QuickActionsGrid';
import { RISE_FIRST_SECTION, Rise } from '../components/Rise';
import { RoomCaptainCard } from '../components/RoomCaptainCard';
import { ShortcutRow } from '../components/ShortcutRow';
import type { HomeCard, HomeScreenProps, NeedsYouRow, QuickActionTileData, SigninPromptMethod } from '../types';
import { INBOX_TAB_ROUTE, PROFILE_MODULE, openRoute, securityRoute } from './navigation';
import { useHome, useKnownCardLabels } from './useHome';

/**
 * Room left under the content of a shared phone for the shell's End shift button, which floats over the bottom of this tab
 * (the shell's own `EndShiftDock`): 44 pt for the button and 10 pt above the tab bar, rounded up.
 */
export const END_SHIFT_ROOM = 64;

export const HOME_TITLE = 'Home';
export const FALLBACK_CARDS_TITLE = 'Today';

/**
 * The edges the Screen pads for Home: the top and bottom (the bar, the tab bar and the safe areas are padded by the scroll
 * view itself, see `HomeScroller`). The sides are left to the scroll view as well, so that its sky and the page behind it
 * run edge to edge.
 */
const HOME_EDGES: readonly ScreenEdge[] = ['top', 'bottom'];

/** "Inbox, 3 waiting": the bell opens the Inbox tab, whose badge counts approvals, tasks and notifications together. */
export function bellLabel(badge: number): string {
  return badge > 0 ? `Inbox, ${badge} waiting` : 'Inbox';
}

/**
 * The Home tab: one screen for every role. The server lays it out (GET /home): the sections, cards and tiles arrive
 * ready-made for the person's role, and the app decides nothing about roles. It draws what it gets and hides any row,
 * card, shortcut or tile whose module is not installed in this build.
 *
 * Top to bottom: the sky with the date, the greeting and the role line; the bell with the Inbox badge; "Needs you"; the
 * count cards; the shortcuts; the quick actions; the "Sign in faster" card; the room captain card; "From the feed". The
 * Admin Home task fills the optional props (see `HomeScreenProps`); the screen works without all of them.
 */
export function HomeScreen({
  profile,
  renderBelowGreeting,
  renderProposed,
  onRetryCard,
  onEditQuickActions,
  onOpenWifiTile,
  onReorder,
}: HomeScreenProps = {}) {
  const me = useMe();
  const shared = useIsSharedDevice();
  const { space } = useTheme();
  const { home, summary, counts, refresh } = useHome(profile);
  const registry = getRegistry();
  const has = useCallback((module: string) => registry.has(module), [registry]);
  const knownLabels = useKnownCardLabels(home === undefined, has, profile);

  // --- The prompt card ("Sign in faster") ----------------------------------------------------------------------

  const [dismissed, setDismissed] = useState<SigninPromptMethod | null>(null);
  const dismissing = useRef(false);
  const offered = me?.signin.prompt ?? null;
  // "Set up" opens the profile module's security screen: without that module in the build the card would lead nowhere.
  const prompt: SigninPromptMethod | null = offered !== null && offered !== dismissed && has(PROFILE_MODULE) ? offered : null;

  const notNow = async (method: SigninPromptMethod) => {
    if (dismissing.current) return;
    dismissing.current = true;
    // The card leaves at once; it comes back only when the server did not take the answer.
    setDismissed(method);
    try {
      await dismissPrompt(method);
      void refreshMe();
    } catch (error) {
      setDismissed(null);
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    } finally {
      dismissing.current = false;
    }
  };

  // --- Scrolling while a tile is held -----------------------------------------------------------------------------

  const scrollRef = useRef<Animated.ScrollView>(null);
  const setScrolling = useCallback((on: boolean) => {
    try {
      (scrollRef.current as unknown as { setNativeProps?: (props: object) => void } | null)?.setNativeProps?.({ scrollEnabled: on });
    } catch {
      // Holding a tile still works without stopping the scroll; there is nothing to report.
    }
  }, []);

  // --- What to draw ---------------------------------------------------------------------------------------------------

  // A tile the app cannot open is not drawn: the server's route is refused, and it is not the wifi tile with its handler.
  const wifiHandled = onOpenWifiTile !== undefined;
  const layout = useMemo(() => {
    if (!home) return null;
    const opens = (tile: QuickActionTileData) => routeOf(tile.route) !== null || (tile.id === 'wifi' && wifiHandled);
    return layoutQuickActions({ ...home.quick_actions, items: home.quick_actions.items.filter(opens) }, has);
  }, [home, has, wifiHandled]);

  const openCard = (card: HomeCard) => void openRoute(card.route);
  const retryCard = (card: HomeCard) => {
    if (onRetryCard) onRetryCard(card.id);
    else void summary.refetch();
  };
  const openNeed = (row: NeedsYouRow) => void openRoute(row.route);
  const openTile = (tile: QuickActionTileData) => {
    if (tile.id === 'wifi' && onOpenWifiTile) onOpenWifiTile();
    else void openRoute(tile.route);
  };
  const opensLabel = (module: string) => registry.get(module)?.title;

  const badge = counts?.badge ?? 0;
  const bell: NavBarAction = {
    testID: 'home-bell',
    icon: 'bell',
    label: bellLabel(badge),
    badge,
    onPress: () => void openRoute(INBOX_TAB_ROUTE),
  };
  const navBar = <HomeNavBar testID="home-nav" title={HOME_TITLE} trailing={bell} />;

  const name = home?.greeting.first_name || firstNameOf(me?.user.name);
  const greeting = <Greeting name={name} line={home?.greeting.line} lineIcon={home?.greeting.line_icon} />;
  const bottomInset = TAB_BAR_CLEARANCE + (shared ? END_SHIFT_ROOM : 0);

  // --- No answer yet ----------------------------------------------------------------------------------------------

  if (home === undefined) {
    const forbidden = isApiError(summary.error) && summary.error.isForbidden();
    let body: React.ReactNode;
    if (forbidden) {
      body = (
        <Group>
          <ForbiddenState />
        </Group>
      );
    } else if (summary.isError) {
      body = (
        <Group>
          <ErrorState
            testID="home-error"
            title="Couldn't load Home"
            error={summary.error as ErrorLike}
            onRetry={() => void summary.refetch()}
            retrying={summary.isFetching}
          />
        </Group>
      );
    } else if (summary.fetchStatus === 'paused') {
      // Offline with nothing saved: the read waits for a connection, so say so instead of a skeleton that never ends.
      body = (
        <Group>
          <ErrorState
            testID="home-offline-empty"
            title="Couldn't load Home"
            error={{ code: 'network', status: 0 }}
            onRetry={() => void summary.refetch()}
            retrying={false}
          />
        </Group>
      );
    } else {
      body = <HomeSkeleton labels={knownLabels} />;
    }

    return (
      <Screen testID="home-screen" navBar={navBar} scroll="list" edges={HOME_EDGES} bottomInset={bottomInset}>
        <HomeScroller onRefresh={refresh}>
          {greeting}
          <View style={{ marginTop: -SKY_BODY_OVERLAP }}>{body}</View>
        </HomeScroller>
      </Screen>
    );
  }

  // --- The screen -------------------------------------------------------------------------------------------------------

  // A row whose route the app refuses is not drawn (a row with a chevron that does nothing); the empty line still follows
  // the server's own list.
  const needs = visibleNeedsYou(home.needs_you, has).filter((row) => routeOf(row.route) !== null);
  const cards = visibleCards(home.cards.items, has);
  const proposed = visibleCards(home.proposed.items, has);
  const shortcuts = home.shortcuts.filter((shortcut) => isInstalledModule(has, shortcut.module) && routeOf(shortcut.route) !== null);
  const asOf = home.as_of ? formatTime(home.as_of) : '';

  const room = home.room_captain;
  const roomOpens = room !== null && isInstalledModule(has, room.module) && routeOf(room.route) !== null;
  const post = home.highlights.post;
  const feedInstalled = post !== null && has('feed') && routeOf(post.route) !== null;

  const dragged = onReorder && layout ? (order: string[]) => onReorder(orderAfterDrag(order, layout.rest)) : undefined;

  return (
    <Screen testID="home-screen" navBar={navBar} scroll="list" edges={HOME_EDGES} bottomInset={bottomInset}>
      <HomeScroller scrollRef={scrollRef} onRefresh={refresh}>
        {greeting}
        <View style={{ marginTop: -SKY_BODY_OVERLAP, paddingTop: space.xs }}>
          {renderBelowGreeting ? renderBelowGreeting(home) : null}

          <Rise index={RISE_FIRST_SECTION}>
            <NeedsYouSection rows={needs} canApprove={home.can_approve} serverRowCount={home.needs_you.length} onOpen={openNeed} />
          </Rise>

          <Rise index={RISE_FIRST_SECTION + 1}>
            <CardsGrid
              title={home.cards.title || FALLBACK_CARDS_TITLE}
              asOf={asOf === '' ? undefined : `as of ${asOf}`}
              cards={cards}
              opensLabel={opensLabel}
              onOpen={openCard}
              onRetry={retryCard}
            />
          </Rise>

          {renderProposed && proposed.length > 0 ? renderProposed(proposed, home.proposed.title) : null}

          <Rise index={RISE_FIRST_SECTION + 2}>
            <ShortcutRow shortcuts={shortcuts} onOpen={(shortcut) => void openRoute(shortcut.route)} />
          </Rise>

          <Rise index={RISE_FIRST_SECTION + 3}>
            <QuickActionsGrid
              tiles={layout?.shown ?? []}
              editable={home.quick_actions.editable}
              onOpen={openTile}
              onReorder={dragged}
              onEdit={onEditQuickActions}
              onDragChange={(dragging) => setScrolling(!dragging)}
            />
          </Rise>

          {prompt !== null ? (
            <Rise index={RISE_FIRST_SECTION + 4}>
              <PromptCard method={prompt} onSetUp={(method) => void openRoute(securityRoute(method))} onNotNow={(method) => void notNow(method)} />
            </Rise>
          ) : null}

          {room !== null ? (
            <Rise index={RISE_FIRST_SECTION + 5}>
              <RoomCaptainCard card={room} onOpen={roomOpens ? () => void openRoute(room.route) : undefined} />
            </Rise>
          ) : null}

          <Rise index={RISE_FIRST_SECTION + 6}>
            <FeedHighlight post={post} review={home.highlights.review} onOpenPost={feedInstalled ? (target) => void openRoute(target.route) : undefined} />
          </Rise>
        </View>
      </HomeScroller>
    </Screen>
  );
}
