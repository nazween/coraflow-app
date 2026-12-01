import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRecyclingState } from '@shopify/flash-list';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeIn, ReduceMotion, SlideInLeft } from 'react-native-reanimated';

import { relativeTime } from '@/lib/format';
import { Icon, Pill, PressableScale, Text, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import {
  TOP_COUNT,
  SHOW_TOP_LABEL,
  barFraction,
  barOpacity,
  leaderCount,
  medalOf,
  mentionsHeaderLabel,
  periodText,
  rowLabel,
  showAllLabel,
  visibleRows,
} from '../cardText';
import type { FeedLeaderboardEntry, FeedMentionsDetails } from '../types';

import { MoreGlyph } from './Glyphs';
import { HeartButton } from './HeartButton';
import { medalColors, useMentionsColors, type MentionsColors } from './mentionsTheme';
import { PersonDot } from './PersonDot';
import type { CardCommon } from './types';

/** The title the website puts on the leaderboard. */
export const MENTIONS_TITLE = 'Top-rated Freedom Fighters';

const MEDAL = 32;
const DOT = 36;
const BAR_HEIGHT = 6;
/** Each bar starts a little after the one above it, up to this many steps. */
const BAR_STEP_MS = 40;
const BAR_STEP_MAX = 8;

const BAR_IN = (index: number) =>
  SlideInLeft.duration(duration.standard)
    .delay(Math.min(index, BAR_STEP_MAX) * BAR_STEP_MS)
    .easing(easing.ease)
    .reduceMotion(ReduceMotion.Never);
const ROW_IN = FadeIn.duration(duration.fade).reduceMotion(ReduceMotion.Never);

export interface MentionsCardProps extends CardCommon {
  details: FeedMentionsDetails;
}

/**
 * The TripAdvisor guest-mentions post as the website draws it (X-APP-06): an emerald header with a "Guest mentions" chip and a
 * trophy, the period and the totals, then a ranked list. Each row has its place (gold, silver and bronze for the first three),
 * the person's photo or initials, the name, a department chip, the count, and a bar as long as the count is against the
 * leader's, in emerald that fades down the places. The top ten show first; "Show all N" opens the rest and "Show top 10" shuts
 * them. A screen reader hears each row as one sentence ("Rank 1, Test One, Spa, 11 mentions") and the toggle as an expandable button.
 *
 * It replaces the plain text of the post, so it has no text of its own (the website hides the text the same way); the heart and the
 * card menu stay.
 */
export const MentionsCard = memo(function MentionsCard({
  item,
  details,
  onToggleHeart,
  onMenu,
  onShowReactors,
  testID,
}: MentionsCardProps) {
  const { color, space, reduceMotion } = useTheme();
  const emerald = useMentionsColors();
  const id = testID ?? `feed-card-${item.key}`;
  const [expanded, setExpanded] = useRecyclingState(false, [item.key]);
  const rows = details.leaderboard;
  const shown = visibleRows(rows, expanded);
  const leader = leaderCount(rows);
  const period = periodText(details);
  const time = relativeTime(item.published_at);
  const canToggle = rows.length > TOP_COUNT;
  const toggleLabel = expanded ? SHOW_TOP_LABEL : showAllLabel(rows.length);

  return (
    <CardSurface testID={id}>
      <LinearGradient
        testID={`${id}-header`}
        colors={[emerald.headerFrom, emerald.headerTo]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ padding: space.lg, gap: space.md }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.sm }}>
          {/* The chip says "Guest mentions"; the header's sentence below says it again for a screen reader, so the chip is skipped. */}
          <View
            testID={`${id}-chip`}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: emerald.chipFill,
              borderRadius: 14,
              paddingVertical: 4,
              paddingLeft: 9,
              paddingRight: 11,
            }}
          >
            <Icon name="trophy" size={16} color={emerald.chipInk} strokeWidth="pill" />
            <Text role="caption" style={{ color: emerald.chipInk }}>
              Guest mentions
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
            {item.is_pinned ? <Pill label="Pinned" icon="pin" tone="coral" style={{ backgroundColor: color.card }} testID={`${id}-pinned`} /> : null}
            {time !== '' ? (
              <Text role="caption" style={{ color: emerald.headerInkSoft }} testID={`${id}-time`}>
                {time}
              </Text>
            ) : null}
            {onMenu ? (
              <PressableScale
                testID={`${id}-header-menu`}
                accessibilityLabel="Post options"
                accessibilityHint="Shows what you can do with it"
                onPress={() => onMenu(item)}
                style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginRight: -space.sm, marginVertical: -space.sm }}
              >
                <MoreGlyph color={emerald.headerInk} />
              </PressableScale>
            ) : null}
          </View>
        </View>

        <View testID={`${id}-summary`} accessible accessibilityRole="header" accessibilityLabel={mentionsHeaderLabel(details, MENTIONS_TITLE)} style={{ gap: space.xs }}>
          <Text role="section" style={{ color: emerald.headerInk }}>
            {MENTIONS_TITLE}
          </Text>
          {period !== null ? (
            <Text role="subhead" style={{ color: emerald.headerInkSoft }} testID={`${id}-period`}>
              {period}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.xl, rowGap: space.xs, marginTop: space.xs }}>
            <Stat value={details.total} label={details.total === 1 ? 'mention' : 'mentions'} color={emerald} testID={`${id}-total`} />
            <Stat value={details.employees} label={details.employees === 1 ? 'person' : 'people'} color={emerald} testID={`${id}-people`} />
          </View>
        </View>
      </LinearGradient>

      <View testID={`${id}-rows`}>
        {shown.map((row, index) => (
          <Animated.View key={`${row.rank}-${row.name}`} entering={index >= TOP_COUNT && !reduceMotion ? ROW_IN : undefined}>
            <LeaderRow
              id={id}
              row={row}
              index={index}
              total={rows.length}
              leader={leader}
              emerald={emerald}
              animateBar={!reduceMotion}
            />
          </Animated.View>
        ))}
      </View>

      {canToggle ? (
        <PressableScale
          testID={`${id}-toggle`}
          accessibilityRole="button"
          accessibilityLabel={toggleLabel}
          accessibilityHint={expanded ? 'Shows only the top 10' : 'Shows everyone on the list'}
          accessibilityState={{ expanded }}
          haptic="selection"
          scaleTo={1}
          onPress={() => setExpanded(!expanded)}
          style={({ pressed }) => ({
            minHeight: space.hit,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: space.sm,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: color.sep,
            backgroundColor: pressed ? emerald.tint : 'transparent',
          })}
        >
          <Text role="subhead" style={{ color: emerald.ink }}>
            {toggleLabel}
          </Text>
          <View style={{ transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }}>
            <Icon name="chev-r" size={16} color={emerald.ink} strokeWidth="strong" />
          </View>
        </PressableScale>
      ) : null}

      {item.reactions.enabled ? (
        <View
          style={{
            paddingHorizontal: space.md,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: color.sep,
          }}
        >
          <HeartButton
            testID={`${id}-heart`}
            count={item.reactions.count}
            reacted={item.reactions.reacted}
            onToggle={() => onToggleHeart(item)}
            onShowReactors={onShowReactors ? () => onShowReactors(item) : undefined}
          />
        </View>
      ) : null}
    </CardSurface>
  );
});

/**
 * The card's surface: the kit's rounded, lifted card colour with a clip, as a plain view so that the gradient header and the rows
 * go edge to edge and the kit Card does not draw lines between them.
 */
function CardSurface({ children, testID }: { children: React.ReactNode; testID: string }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View testID={testID} style={[{ borderRadius: radius.card, backgroundColor: color.card }, shadow.card]}>
      <View style={{ borderRadius: radius.card, overflow: 'hidden' }}>{children}</View>
    </View>
  );
}

function Stat({ value, label, color, testID }: { value: number; label: string; color: MentionsColors; testID: string }) {
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
      <Text role="title2" tabular style={{ color: color.headerInk }}>
        {value}
      </Text>
      <Text role="subhead" style={{ color: color.headerInkSoft }}>
        {label}
      </Text>
    </View>
  );
}

interface LeaderRowProps {
  id: string;
  row: FeedLeaderboardEntry;
  index: number;
  total: number;
  leader: number;
  emerald: MentionsColors;
  animateBar: boolean;
}

/** One person of the list: the place, the face, the name with a department chip and the bar, and the count. One sentence for a screen reader. */
function LeaderRow({ id, row, index, total, leader, emerald, animateBar }: LeaderRowProps) {
  const { color, space } = useTheme();
  const fraction = barFraction(row.count, leader);
  const rowId = `${id}-row-${row.rank}`;

  return (
    <View
      testID={rowId}
      accessible
      accessibilityLabel={rowLabel(row)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingHorizontal: space.lg,
        paddingVertical: space.sm + 2,
        borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: color.sep,
      }}
    >
      <RankMark rank={row.rank} testID={`${rowId}-rank`} />
      <PersonDot name={row.name} uri={row.avatar_url} size={DOT} testID={`${rowId}-photo`} />
      <View style={{ flex: 1, minWidth: 0, gap: space.sm - 2 }}>
        {/* The name and its department chip share a line while they fit, so a row stays short; a long name pushes the chip below it. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: 2 }}>
          <Text role="callout" style={{ flexShrink: 1 }}>
            {row.name}
          </Text>
          {row.department !== null ? (
            <View testID={`${rowId}-department`} style={{ backgroundColor: color.fill, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 1 }}>
              <Text role="caption" tone="muted">
                {row.department}
              </Text>
            </View>
          ) : null}
        </View>
        <View
          testID={`${rowId}-track`}
          style={{ height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: emerald.track, overflow: 'hidden' }}
        >
          <Animated.View
            testID={`${rowId}-bar`}
            entering={animateBar ? BAR_IN(index) : undefined}
            style={{
              width: `${fraction * 100}%`,
              height: '100%',
              borderRadius: BAR_HEIGHT / 2,
              backgroundColor: emerald.bar,
              opacity: barOpacity(index, total),
            }}
          />
        </View>
      </View>
      <View
        testID={`${rowId}-count`}
        style={{ minWidth: 40, alignItems: 'center', backgroundColor: emerald.tint, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 }}
      >
        <Text role="subhead" tabular style={{ color: emerald.ink }} maxFontSizeMultiplier={1.3}>
          {row.count}
        </Text>
      </View>
    </View>
  );
}

/** The place: a gold, silver or bronze disc for the first three, a plain number after that. The number is there either way. */
function RankMark({ rank, testID }: { rank: number; testID: string }) {
  const medal = medalOf(rank);
  if (medal === null) {
    return (
      <View style={{ width: MEDAL, alignItems: 'center' }}>
        <Text role="subhead" tone="muted" tabular maxFontSizeMultiplier={1.3} testID={testID}>
          {rank}
        </Text>
      </View>
    );
  }
  const look = medalColors[medal];
  return (
    <LinearGradient
      testID={testID}
      colors={[look.from, look.to]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: MEDAL, height: MEDAL, borderRadius: MEDAL / 2, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text role="subhead" tabular maxFontSizeMultiplier={1.3} style={{ color: look.ink }} testID={`${testID}-number`}>
        {rank}
      </Text>
    </LinearGradient>
  );
}
