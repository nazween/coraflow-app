import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type Animated from 'react-native-reanimated';
import { useAnimatedReaction, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useMe } from '@/lib/auth';
import { useCaps, type InboxCounts, type InboxSection } from '@/lib/modules';
import { getRegistry } from '@/lib/modules/installed';
import { ForbiddenState, Group, NavBar, Screen, Section, SkeletonRow, TAB_BAR_CLEARANCE, useScreenScroll, useTheme } from '@/ui';

import { useInboxCounts } from '../hooks/useInboxCounts';
import { useNotificationActions } from '../hooks/useNotificationActions';
import { UNREAD_COUNT_KEY } from '../keys';
import { InboxHostContext, type InboxHost } from './InboxHost';
import { revealInScroll, type ScrollLike } from './scroll';

export const INBOX_TITLE = 'Inbox';
export const MARK_ALL_LABEL = 'Mark all read';

/** The row id of a `highlight` parameter ("42"), or null for anything that is not a notification id. */
export function parseHighlight(value: unknown): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw === 'number') return Number.isInteger(raw) && raw > 0 ? raw : null;
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,15}$/.test(raw)) return null;
  return Number(raw);
}

/**
 * True when the end of the content is within half a screen below what is visible: the moment to ask for the next page. It runs on
 * the UI thread (it reads the scroll there), so it uses nothing from outside.
 */
export function isNearEnd(scrollY: number, viewport: number, contentHeight: number): boolean {
  'worklet';
  if (!(contentHeight > 0) || !(viewport > 0)) return false;
  return scrollY + viewport >= contentHeight - viewport * 0.5;
}

export interface InboxScreenProps {
  /**
   * The notification to scroll to and highlight once. The tab reads it from `/(tabs)/inbox?highlight=<id>` (the shell sends a
   * push that has a notification id and no route there); a test or another screen may pass it.
   */
  highlight?: string | number | null;
}

interface BodyProps {
  sections: readonly InboxSection[];
  counts: InboxCounts | undefined;
  highlightId: number | null;
  scrollRef: React.RefObject<Animated.ScrollView | null>;
}

/**
 * The inside of the Inbox screen: the sections, in registry order. It sits inside the Screen so that it can read the scroll
 * (to load the next page near the end, and to scroll a row into view) and passes what its sections need through
 * `InboxHostContext`.
 */
function InboxBody({ sections, counts, highlightId, scrollRef }: BodyProps) {
  const screen = useScreenScroll();
  const me = useMe();
  const { reduceMotion } = useTheme();
  const { height: viewport } = useWindowDimensions();
  const contentHeight = useSharedValue(0);
  const listeners = useRef(new Set<() => void>());

  const scrollY = screen?.scrollY;
  const insetTop = screen?.contentInset.top ?? 0;
  const insetBottom = screen?.contentInset.bottom ?? 0;
  // What the stable callbacks below read when they run, so they never need to change.
  const latest = useRef({ insetTop, insetBottom, reduceMotion });
  useEffect(() => {
    latest.current = { insetTop, insetBottom, reduceMotion };
  });

  const fire = useCallback(() => {
    for (const listener of [...listeners.current]) listener();
  }, []);

  // Near the end: tell the sections. It also fires when the content grows while the end is still near (a page arrived and the
  // list is still short), so a short list keeps loading until it fills the screen.
  useAnimatedReaction(
    () => {
      if (!scrollY || contentHeight.get() <= 0) return -1;
      const total = contentHeight.get() + insetTop + insetBottom;
      return isNearEnd(scrollY.get(), viewport, total) ? total : -1;
    },
    (current, previous) => {
      if (current !== -1 && current !== previous) scheduleOnRN(fire);
    },
  );

  const onNearEnd = useCallback((listener: () => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const revealElement = useCallback(
    (element: View | null) =>
      revealInScroll({
        element,
        scrollView: scrollRef.current as unknown as ScrollLike | null,
        topInset: latest.current.insetTop,
        bottomInset: latest.current.insetBottom,
        currentY: () => scrollY?.get() ?? 0,
        animated: !latest.current.reduceMotion,
      }),
    [scrollRef, scrollY],
  );

  const host = useMemo<InboxHost>(() => ({ highlightId, revealElement, onNearEnd }), [highlightId, revealElement, onNearEnd]);

  return (
    <InboxHostContext.Provider value={host}>
      <View testID="inbox-content" onLayout={(event) => contentHeight.set(event.nativeEvent.layout.height)}>
        {sections.length === 0 ? (
          <Group>
            {/* Without the person's capabilities (not loaded yet) every section is hidden: that is not "no access". */}
            {me === null ? <SkeletonRow testID="inbox-loading" count={4} card /> : <ForbiddenState testID="inbox-forbidden" />}
          </Group>
        ) : (
          sections.map((section) => {
            const Body = section.component;
            const count = counts ? section.count(counts) : 0;
            return (
              <Group key={section.module} testID={`inbox-section-${section.module}`}>
                <Section title={section.title} aside={count > 0 ? String(count) : undefined}>
                  <Body />
                </Section>
              </Group>
            );
          })
        )}
      </View>
    </InboxHostContext.Provider>
  );
}

/**
 * The Inbox tab (NOTIF-01 to NOTIF-04): everything that waits on the person, in one place. The large title "Inbox" with
 * "Mark all read", then every section the registry offers for the person's capabilities, in registry order, each under its title
 * and count. Wave B's modules add Approvals and Tasks; the Notifications section (this module's) comes last. With only this
 * module installed the screen shows the Notifications section alone.
 *
 * The host draws each section's title and its count; a section's component draws only its own rows. The counts are
 * `useInboxCounts()`: the same query as the shell's tab badge and Home, so one request serves all three. The app icon badge
 * follows the unread number.
 *
 * Pull to refresh asks again for every module that has a section. A push with a notification id and no route lands here with
 * `?highlight=<id>`: the Notifications section scrolls to that row and highlights it once.
 */
export function InboxScreen({ highlight }: InboxScreenProps = {}) {
  const params = useLocalSearchParams<{ highlight?: string | string[] }>();
  const highlightId = highlight !== undefined ? parseHighlight(highlight) : parseHighlight(params.highlight);

  const caps = useCaps();
  const registry = getRegistry();
  const sections = useMemo(() => registry.inboxSections(caps), [registry, caps]);
  const countsQuery = useInboxCounts({ enabled: sections.length > 0 });
  const counts = countsQuery.data;
  const actions = useNotificationActions();
  const client = useQueryClient();
  const scrollRef = useRef<Animated.ScrollView>(null);

  const unread = counts?.counts[UNREAD_COUNT_KEY];
  const refresh = useCallback(async () => {
    const modules = new Set(['notification', ...sections.map((section) => section.module)]);
    await Promise.all([...modules].map((module) => client.refetchQueries({ queryKey: [module], type: 'active' })));
  }, [client, sections]);

  const navBar = (
    <NavBar
      testID="inbox-nav"
      title={INBOX_TITLE}
      largeTitle
      trailing={{ testID: 'inbox-mark-all-read', label: MARK_ALL_LABEL, onPress: actions.markAllRead, disabled: unread === 0 }}
    />
  );

  return (
    <Screen testID="inbox-screen" navBar={navBar} bottomInset={TAB_BAR_CLEARANCE} onRefresh={refresh} scrollRef={scrollRef}>
      <InboxBody sections={sections} counts={counts} highlightId={highlightId} scrollRef={scrollRef} />
    </Screen>
  );
}
