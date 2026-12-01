import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef } from 'react';
import {
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Text, useTheme } from '@/ui';

import { compareDays, diffDays, formatDay, formatLong, todayYmd, ymd as toYmd } from './mvt';

/** Rows drawn before the first scroll: a screenful of days with their entries. */
const INITIAL_ROWS = 30;

/** What shows under a day that has nothing in it. */
export const AGENDA_EMPTY_MESSAGE = 'Nothing planned';

type Row<T> = { kind: 'item'; item: T; index: number; key: string } | { kind: 'empty'; key: string };

interface AgendaSection<T> {
  /** "YYYY-MM-DD", or "" for the items whose day could not be read. */
  day: string;
  key: string;
  data: Row<T>[];
}

export interface AgendaItemInfo {
  /** The position of the item in `items`. */
  index: number;
  /** The Maldives day it is listed under, "YYYY-MM-DD". */
  day: string;
}

export interface AgendaListProps<T> {
  /** The things to list. Their order inside a day is kept; the days are put in date order. */
  items: readonly T[];
  /** The day of an item: "YYYY-MM-DD", or an ISO 8601 text (its Maldives day is used). */
  getDay: (item: T) => string | null | undefined;
  /** One entry of a day. */
  renderItem: (item: T, info: AgendaItemInfo) => React.ReactElement | null;
  /** A stable key for an item. Default: its position. */
  keyExtractor?: (item: T, index: number) => string;
  /** Days to list even when nothing happens on them, "YYYY-MM-DD" (a week, a month): each shows the empty-day message. */
  days?: readonly string[];
  /** What an empty day says. Default "Nothing planned". */
  emptyMessage?: string;
  /** What today is, "YYYY-MM-DD". Default: today in Maldives. */
  today?: string;
  /** Pull to refresh. */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** The end of the list is near: load the next page. */
  onEndReached?: () => void;
  ListHeaderComponent?: React.ReactElement | null;
  ListFooterComponent?: React.ReactElement | null;
  /** What shows when there are no items and no `days`. */
  ListEmptyComponent?: React.ReactElement | null;
  /** Room at the bottom for a tab bar or a floating button. */
  bottomInset?: number;
  /**
   * False to lay every day out in full and leave the scrolling to a parent (a list inside a scrolling card or the dev gallery).
   * Headers then do not stick and `scrollToDay` has nothing to scroll. Default true.
   */
  scrollEnabled?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export interface AgendaListHandle {
  /**
   * Scrolls the day's header to the top. A day that is not listed scrolls to the next later day; nothing happens when no
   * later day is listed. Returns the day it went to, or null.
   */
  scrollToDay(ymd: string, options?: { animated?: boolean }): string | null;
}

/** The text of a day's header: "Today, Sun 22 Nov", "Tomorrow, Mon 23 Nov", "Yesterday, ..." or "Sun 22 Nov". */
export function agendaDayTitle(day: string, today: string): string {
  const base = formatDay(day);
  const now = toYmd(today);
  if (now === '' || base === '') return base;
  const apart = diffDays(now, day);
  if (apart === 0) return `Today, ${base}`;
  if (apart === 1) return `Tomorrow, ${base}`;
  if (apart === -1) return `Yesterday, ${base}`;
  return base;
}

function sectionsOf<T>(
  items: readonly T[],
  getDay: (item: T) => string | null | undefined,
  days: readonly string[] | undefined,
  keyExtractor: ((item: T, index: number) => string) | undefined,
): AgendaSection<T>[] {
  const byDay = new Map<string, Row<T>[]>();
  const undated: Row<T>[] = [];
  items.forEach((item, index) => {
    const day = toYmd(getDay(item));
    const row: Row<T> = { kind: 'item', item, index, key: keyExtractor ? keyExtractor(item, index) : String(index) };
    if (day === '') {
      undated.push(row);
      return;
    }
    const list = byDay.get(day);
    if (list) list.push(row);
    else byDay.set(day, [row]);
  });
  for (const extra of days ?? []) {
    const day = toYmd(extra);
    if (day !== '' && !byDay.has(day)) byDay.set(day, []);
  }
  const sections: AgendaSection<T>[] = [...byDay.keys()]
    .sort((a, b) => compareDays(a, b))
    .map((day) => {
      const rows = byDay.get(day) as Row<T>[];
      return { day, key: day, data: rows.length > 0 ? rows : [{ kind: 'empty', key: `${day}-empty` }] };
    });
  if (undated.length > 0) sections.push({ day: '', key: 'undated', data: undated });
  return sections;
}

function AgendaListInner<T>(
  {
    items,
    getDay,
    renderItem,
    keyExtractor,
    days,
    emptyMessage = AGENDA_EMPTY_MESSAGE,
    today,
    onRefresh,
    refreshing = false,
    onEndReached,
    ListHeaderComponent,
    ListFooterComponent,
    ListEmptyComponent,
    bottomInset = 0,
    scrollEnabled = true,
    contentContainerStyle,
    style,
    testID,
  }: AgendaListProps<T>,
  ref: React.ForwardedRef<AgendaListHandle>,
) {
  const theme = useTheme();
  const { color, space } = theme;
  const todayText = today ?? todayYmd();
  const listRef = useRef<SectionList<Row<T>, AgendaSection<T>>>(null);

  const sections = useMemo(() => sectionsOf(items, getDay, days, keyExtractor), [items, getDay, days, keyExtractor]);

  // Scrolling to a day that is far down needs its place, which the list only learns as it renders: go to a rough place, then ask again.
  const wanted = useRef<{ sectionIndex: number; animated: boolean } | null>(null);
  const scrollTo = useCallback((sectionIndex: number, animated: boolean) => {
    wanted.current = { sectionIndex, animated };
    listRef.current?.scrollToLocation({ sectionIndex, itemIndex: 0, viewOffset: 0, viewPosition: 0, animated });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      scrollToDay(day, options) {
        const target = toYmd(day);
        if (target === '') return null;
        const sectionIndex = sections.findIndex((section) => section.day !== '' && compareDays(section.day, target) >= 0);
        if (sectionIndex < 0) return null;
        scrollTo(sectionIndex, options?.animated ?? true);
        return sections[sectionIndex].day;
      },
    }),
    [sections, scrollTo],
  );

  const onScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      listRef.current?.getScrollResponder()?.scrollTo({ y: info.averageItemLength * info.index, animated: false });
      const again = wanted.current;
      if (again) setTimeout(() => scrollTo(again.sectionIndex, again.animated), 120);
    },
    [scrollTo],
  );

  const renderRow = useCallback(
    ({ item: row, section }: { item: Row<T>; section: AgendaSection<T> }) => {
      if (row.kind === 'empty') {
        return (
          <View style={[styles.empty, { paddingHorizontal: space.gutter }]} testID={`agenda-empty-${section.day}`}>
            <Text role="subhead" tone="muted">
              {emptyMessage}
            </Text>
          </View>
        );
      }
      return renderItem(row.item, { index: row.index, day: section.day });
    },
    [renderItem, emptyMessage, space.gutter],
  );

  const renderHeader = useCallback(
    ({ section }: { section: AgendaSection<T> }) => {
      const isToday = section.day !== '' && section.day === todayText;
      const title = section.day === '' ? 'No date' : agendaDayTitle(section.day, todayText);
      return (
        <View
          testID={`agenda-header-${section.day || 'undated'}`}
          accessibilityRole="header"
          accessible
          accessibilityLabel={section.day === '' ? 'No date' : `${formatLong(section.day)}${isToday ? ', today' : ''}`}
          style={[styles.header, { backgroundColor: color.bg, paddingHorizontal: space.gutter }]}
        >
          <Text role="callout" tone={isToday ? 'tealInk' : 'lagoon'}>
            {title}
          </Text>
        </View>
      );
    },
    [todayText, color.bg, space.gutter],
  );

  return (
    <SectionList<Row<T>, AgendaSection<T>>
      ref={listRef}
      testID={testID ?? 'agenda-list'}
      style={style}
      sections={sections}
      keyExtractor={(row) => row.key}
      renderItem={renderRow}
      renderSectionHeader={renderHeader}
      stickySectionHeadersEnabled
      scrollEnabled={scrollEnabled}
      initialNumToRender={INITIAL_ROWS}
      onScrollToIndexFailed={onScrollToIndexFailed}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      ListHeaderComponent={ListHeaderComponent}
      ListFooterComponent={ListFooterComponent}
      ListEmptyComponent={ListEmptyComponent}
      contentContainerStyle={[{ paddingBottom: bottomInset }, contentContainerStyle]}
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.muted} /> : undefined}
      showsVerticalScrollIndicator={false}
    />
  );
}

/**
 * Things grouped by day under sticky day headers: "Today, Sun 22 Nov" over its entries, an empty-day message under a day with
 * nothing in it, and `scrollToDay` on the ref. The days are in date order; the entries keep the order they came in.
 *
 * It lists what it is given and knows no module: the screen loads the items, maps them to rows with `renderItem`, and passes
 * `days` when empty days should show (every day of a week, say). Each header is read as "Sunday, 22 November 2026, today" and
 * is a heading for a screen reader's rotor.
 */
export const AgendaList = forwardRef(AgendaListInner) as <T>(
  props: AgendaListProps<T> & { ref?: React.Ref<AgendaListHandle> },
) => React.ReactElement | null;

const styles = StyleSheet.create({
  header: { paddingTop: 14, paddingBottom: 8, minHeight: 44, justifyContent: 'flex-end' },
  empty: { paddingBottom: 12, minHeight: 44, justifyContent: 'center' },
});
