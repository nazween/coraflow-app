import React, { memo } from 'react';
import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { relativeTime } from '@/lib/format';
import { getRegistry } from '@/lib/modules/installed';
import { Card, Icon, Pill, PressableScale, ProgressBar, Row, Text, useTheme, type IconName, type PillTone } from '@/ui';
import type { Colors } from '@/ui/theme';

import {
  dateParts,
  forText,
  planTitle,
  seatsFraction,
  seatsLeftText,
  seatsOf,
  seatsText,
  stackLabel,
  stackOf,
  whenText,
  type PlanKind,
} from '../cardText';
import { linkRouteOf, openFeedRoute } from '../navigation';
import type { FeedItem, FeedPlanDetails } from '../types';

import { ExpandableText } from './ExpandableText';
import { HeartButton } from './HeartButton';
import { PersonDot } from './PersonDot';
import type { CardCommon } from './types';

interface KindLook {
  /** The small label beside the title and the words of the link row. */
  label: string;
  noun: string;
  icon: IconName;
  tone: PillTone;
}

const KINDS: Record<PlanKind, KindLook> = {
  trip: { label: 'Trip', noun: 'trip', icon: 'boat', tone: 'sky' },
  event: { label: 'Event', noun: 'event', icon: 'ticket', tone: 'coral' },
  activity: { label: "Today's activity", noun: 'activity', icon: 'sparkle', tone: 'teal' },
};

/** The diameter of a face in the going stack, and how far each covers the one before. */
const FACE = 28;
const FACE_OVERLAP = 10;
const TILE = 56;

export interface PlanCardProps extends CardCommon {
  details: FeedPlanDetails;
}

/**
 * A trip, an event or an activity of the day, drawn from its `details` (X-APP-06). From the top: a date tile (the month on a
 * coloured band, the day below), what it is and its title; the words of the post (not for a dated trip); the facts with an icon
 * each (when, where, who it is for); the seats as "12 of 20 places" with a slim bar; the faces of the people going (five, then
 * "+N"); the heart and the state of joining (Open to join, Joined or Full), a row drawn only when one of them is there; and the
 * row that opens the trip or event in its own module.
 *
 * Joining happens in that module: "Open to join" opens it, where the one real button is. Full and Joined are only said. An
 * activity has no join, so its card has no state. A trip with a departure shows no words of its own: the portal's words for it are
 * the same facts as plain text, and the website hides them too. Without `details` the entry is drawn by `LinkCard`, as before.
 */
export const PlanCard = memo(function PlanCard({
  item,
  details,
  onToggleHeart,
  onShowReactors,
  renderBelowText,
  fullText = false,
  testID,
}: PlanCardProps) {
  const { color, space, solidInk } = useTheme();
  const id = testID ?? `feed-card-${item.key}`;
  const kind: PlanKind = item.type === 'event' ? 'event' : item.type === 'activity' ? 'activity' : 'trip';
  const look = KINDS[kind];
  const registry = getRegistry();
  const route = linkRouteOf(item.link, (module) => registry.has(module));
  const title = planTitle(item, details, look.label);
  const time = relativeTime(item.published_at);
  const date = dateParts(details.starts_at);
  const accent = accentOf(kind, color, solidInk);

  const when = whenText(details, kind);
  const audience = forText(details);
  const seats = seatsOf(item, details);
  const seatLine = seats !== null ? seatsText(seats) : null;
  const seatLeft = seats !== null ? seatsLeftText(seats) : null;
  const { shown, extra } = stackOf(details.participants, seats?.joined ?? null);

  const joinState = joinStateOf(item.join, route);
  // The website hides the words of a trip it can draw from its departure (feed.blade.php: a trip with `meta.departure_date`):
  // the portal writes them as "New Trip: ..." then "Departure: ..." and "Return: ..." lines, the same facts as the card's, so they
  // would show twice.
  // An event's and an activity's words are the organiser's own, and stay.
  const hideText = kind === 'trip' && (details.starts_at !== null || details.starts_label !== null);
  const hasFooter = item.reactions.enabled || joinState !== null;

  const headerLabel = [look.label, item.is_pinned ? 'Pinned' : null, title, date?.spoken ?? null, time === '' ? null : `posted ${time}`]
    .filter(Boolean)
    .join(', ');

  return (
    <Card separatorInset={0} testID={id}>
      <View style={{ padding: space.lg, gap: space.md }}>
        <View testID={`${id}-header`} accessible accessibilityLabel={headerLabel} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
          <DateTile id={id} date={date} icon={look.icon} accent={accent} />
          <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              <Pill label={look.label} icon={look.icon} tone={look.tone} testID={`${id}-kind`} />
              {item.is_pinned ? <Pill label="Pinned" icon="pin" tone="coral" testID={`${id}-pinned`} /> : null}
              {time !== '' ? (
                <Text role="caption" tone="muted" testID={`${id}-time`}>
                  {time}
                </Text>
              ) : null}
            </View>
            <Text role="callout" testID={`${id}-title`}>
              {title}
            </Text>
          </View>
        </View>

        {!hideText && item.text !== null ? <ExpandableText text={item.text} itemKey={item.key} full={fullText} testID={`${id}-text`} /> : null}
        {!hideText && renderBelowText ? renderBelowText(item) : null}

        {when !== null || details.location !== null || audience !== null ? (
          <View testID={`${id}-facts`} style={{ gap: space.sm }}>
            {when !== null ? <Fact id={`${id}-when`} icon="clock" text={when} spoken={`Time, ${when}`} ink={accent.text} /> : null}
            {details.location !== null ? (
              <Fact id={`${id}-where`} icon="map" text={details.location} spoken={`Location, ${details.location}`} ink={accent.text} />
            ) : null}
            {audience !== null ? <Fact id={`${id}-for`} icon="people" text={audience} spoken={audience} ink={accent.text} /> : null}
          </View>
        ) : null}

        {seats !== null && seatLine !== null ? (
          <View testID={`${id}-seats`} style={{ gap: space.xs + 2 }}>
            <View
              testID={`${id}-seats-line`}
              // The bar below says the same to a screen reader, as its value: the words are for the eye only.
              accessibilityElementsHidden={seats.capacity !== null}
              importantForAccessibility={seats.capacity !== null ? 'no-hide-descendants' : 'auto'}
              style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: space.sm }}
            >
              <Text role="subhead" tone="lagoon" tabular testID={`${id}-seats-text`}>
                {seatLine}
              </Text>
              {seatLeft !== null ? (
                <Text role="caption" tone="muted" testID={`${id}-seats-left`}>
                  {seatLeft}
                </Text>
              ) : null}
            </View>
            {seats.capacity !== null ? (
              <ProgressBar
                testID={`${id}-seats-bar`}
                height={6}
                value={seatsFraction(seats)}
                accessibilityLabel="Places taken"
                valueText={seatLeft !== null ? `${seatLine}, ${seatLeft}` : seatLine}
              />
            ) : null}
          </View>
        ) : null}

        {shown.length > 0 ? (
          <View
            testID={`${id}-going`}
            accessible
            accessibilityLabel={stackLabel(shown, extra)}
            style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 2 }}
          >
            {shown.map((person, index) => (
              <PersonDot
                key={`${index}-${person.name}`}
                testID={`${id}-going-${index}`}
                name={person.name}
                uri={person.avatar_url}
                size={FACE}
                ring
                style={{ marginLeft: index === 0 ? 0 : -FACE_OVERLAP }}
              />
            ))}
            {extra > 0 ? (
              <View
                testID={`${id}-going-more`}
                style={{
                  marginLeft: -FACE_OVERLAP,
                  width: FACE,
                  height: FACE,
                  borderRadius: FACE / 2,
                  borderWidth: 2,
                  borderColor: color.card,
                  backgroundColor: color.fill2,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text role="caption" tone="muted" tabular maxFontSizeMultiplier={1.2} style={{ fontSize: 11, lineHeight: 14 }}>
                  {`+${extra}`}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {hasFooter ? (
          <View
            testID={`${id}-footer`}
            style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.md }}
          >
            {item.reactions.enabled ? (
              <View style={{ marginLeft: -space.xs }}>
                <HeartButton
                  testID={`${id}-heart`}
                  count={item.reactions.count}
                  reacted={item.reactions.reacted}
                  onToggle={() => onToggleHeart(item)}
                  onShowReactors={onShowReactors ? () => onShowReactors(item) : undefined}
                />
              </View>
            ) : (
              <View />
            )}
            {joinState !== null && route !== null ? (
              <JoinState id={id} state={joinState} route={route} noun={look.noun} title={title} />
            ) : null}
          </View>
        ) : null}
      </View>
      {route !== null ? (
        <Row
          testID={`${id}-link`}
          title={`See the ${look.noun}`}
          chevron
          separatorInset={0}
          accessibilityRole="link"
          accessibilityHint={`Opens the ${look.noun}`}
          onPress={() => openFeedRoute(route)}
        />
      ) : null}
    </Card>
  );
});

// ---------------------------------------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------------------------------------

interface Accent {
  /** The band of the date tile. */
  band: string;
  /** The month on the band: the ink that is documented for that fill. */
  bandInk: string;
  /** The wash under the day. */
  tint: string;
  /** The facts' icons and the glyph of a tile with no date: the hue's ink for text and icons. */
  text: string;
}

/** The colours of a kind, all theme tokens: a trip is sky, an event is coral, an activity is teal. */
function accentOf(kind: PlanKind, color: Colors, solidInk: string): Accent {
  switch (kind) {
    case 'event':
      return { band: color.coral, bandInk: color.onCoral, tint: color.coralTint, text: color.coralInk };
    case 'activity':
      return { band: color.tealInk, bandInk: solidInk, tint: color.tealTint, text: color.tealInk };
    default:
      return { band: color.skyInk, bandInk: solidInk, tint: color.skyTint, text: color.skyInk };
  }
}

/**
 * The date as a small calendar page: the month on a coloured band and the day in large figures, or the kind's own icon when the
 * entry has no date the app can read. Its sentence is part of the header's, so it is hidden from a screen reader.
 */
function DateTile({ id, date, icon, accent }: { id: string; date: ReturnType<typeof dateParts>; icon: IconName; accent: Accent }) {
  return (
    <View
      testID={`${id}-date`}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ width: TILE, minHeight: TILE, borderRadius: 14, overflow: 'hidden', backgroundColor: accent.tint, flexShrink: 0 }}
    >
      {date !== null ? (
        <>
          <View style={{ backgroundColor: accent.band, alignItems: 'center', paddingVertical: 2 }}>
            <Text role="caption" maxFontSizeMultiplier={1.2} style={{ color: accent.bandInk, letterSpacing: 0.8, fontSize: 13, lineHeight: 17 }} testID={`${id}-date-month`}>
              {date.month.toUpperCase()}
            </Text>
          </View>
          <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 4 }}>
            <Text role="title2" tone="lagoon" tabular maxFontSizeMultiplier={1.2} testID={`${id}-date-day`}>
              {date.day}
            </Text>
          </View>
        </>
      ) : (
        <View style={{ minHeight: TILE, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={26} color={accent.text} />
        </View>
      )}
    </View>
  );
}

/** One fact: an icon and a sentence that wraps, never cut. */
function Fact({ id, icon, text, spoken, ink }: { id: string; icon: IconName; text: string; spoken: string; ink: string }) {
  const { space } = useTheme();
  return (
    <View testID={id} accessible accessibilityLabel={spoken} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm + 2 }}>
      <View style={{ minHeight: 20, justifyContent: 'center' }}>
        <Icon name={icon} size={18} color={ink} />
      </View>
      <Text role="subhead" style={{ flex: 1, minWidth: 0 }}>
        {text}
      </Text>
    </View>
  );
}

type JoinKind = 'joined' | 'full' | 'open';

/**
 * Which state of joining the card shows: "Joined" or "Full" are said; "open" is a place that can still be taken, which needs the
 * module to be installed (the button opens it). An activity has no join, and neither state is shown for an entry that cannot be
 * joined and is not full.
 */
function joinStateOf(join: FeedItem['join'], route: string | null): JoinKind | null {
  if (join === null) return null;
  if (join.joined) return 'joined';
  if (join.full) return 'full';
  if (!join.joinable || route === null) return null;
  return 'open';
}

interface JoinStateProps {
  id: string;
  state: JoinKind;
  route: string;
  noun: string;
  title: string;
}

/**
 * The state of joining: "Joined" (a tick) or "Full" (an icon and the word) are said; a place that can still be taken is an
 * "Open to join" button that opens the trip or event, where the real Join button is. The words say that it opens, not that it
 * joins: the joining (and its outbox and cache) belongs to that module.
 */
function JoinState({ id, state, route, noun, title }: JoinStateProps) {
  const { color } = useTheme();
  if (state === 'joined') return <Pill label="Joined" icon="check" tone="teal" testID={`${id}-joined`} />;
  if (state === 'full') return <Pill label="Full" icon="people" tone="grey" testID={`${id}-full`} />;

  return (
    <PressableScale
      testID={`${id}-join`}
      accessibilityRole="button"
      accessibilityLabel={`Open to join, ${title}`}
      accessibilityHint={`Opens the ${noun}, where you can join`}
      haptic="light"
      onPress={() => openFeedRoute(route)}
      style={{ minHeight: 44, borderRadius: 22, overflow: 'hidden' }}
    >
      {/* The website's coral-to-pink button. Coral is a fill with black ink, never white text. */}
      <LinearGradient
        colors={[color.coral, color.pink]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 20 }}
      >
        <Text role="subhead" tone="onCoral">
          Open to join
        </Text>
        <Icon name="arrow-r" size={18} color={color.onCoral} strokeWidth="pill" />
      </LinearGradient>
    </PressableScale>
  );
}
