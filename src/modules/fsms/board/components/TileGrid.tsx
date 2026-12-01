import React, { useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { Banner, Button, Card, Icon, IconCircle, Pill, PressableScale, Text, useTheme } from '@/ui';
import { space as spacing } from '@/ui/theme';

import { REFUSED_FALLBACK, type QueuedLine } from '../../outbox';
import type { FsmsTile } from '../../schemas';
import { periodLabel } from '../dates';
import { groupTiles, tileText } from '../format';
import { formIcon, tileLook } from '../status';

/** What a tile says while a line of it waits on the phone. */
export const WAITING_LABEL = 'Waiting to send';
export const FIX_LABEL = 'Fix and send again';

export interface TileCardProps {
  tile: FsmsTile;
  /** The service times, for a tile of a service ("Due from 12:00"). */
  serviceTimes: Record<string, string>;
  /** The lines of this tile that are still in the outbox: waiting, or refused. */
  lines: readonly QueuedLine[];
  /** The sentence the server gave for a refused line. */
  refusal: (entryId: string) => string | null;
  /** The person may fill this tile's form in. */
  canEnter: boolean;
  /** The tile was tapped. `opener` is its main button, so that focus can return to it when the sheet it opens is closed. */
  onOpen: (tile: FsmsTile, opener: React.RefObject<View | null>) => void;
  onRecord: (tile: FsmsTile) => void;
  onSheet: (tile: FsmsTile) => void;
  onFix: (line: QueuedLine, tile: FsmsTile) => void;
  /** Throws a refused line away. The screen asks first (`dismissRefused`): what was typed is lost for good. */
  onDismiss: (line: QueuedLine) => void;
}

/** What opening the tile does: the entry form when the person may fill it in, else the record. Said in words for a screen reader. */
function openHint(tile: FsmsTile, canEnter: boolean): string {
  if (canEnter && tile.record?.status !== 'submitted' && tile.record?.status !== 'verified') return 'Opens the entry form';
  return tile.record ? 'Opens the record' : 'Nothing is recorded yet';
}

/**
 * One tile of the board: an icon, the title (the equipment, the service or the form), the form's name, what the last line said,
 * who took it, how far the day's checks have got, and the tile's status as an icon and a word. The main area opens the entry
 * form (or the record, for a person who may only read); two 44 pt buttons open the record and the month sheet. A line still on
 * the phone says "Waiting to send" on the tile; a line the server refused shows the server's sentence, and can be fixed.
 */
export function TileCard({ tile, serviceTimes, lines, refusal, canEnter, onOpen, onRecord, onSheet, onFix, onDismiss }: TileCardProps) {
  const { space, color } = useTheme();
  const look = tileLook(tile);
  const text = tileText(tile, serviceTimes);
  const testID = `fsms-tile-${tile.key}`;
  const waiting = lines.some((line) => line.waiting);
  const main = useRef<View>(null);

  return (
    <Card padded style={styles.card} testID={testID}>
      <View style={styles.inner}>
      <PressableScale
        ref={main}
        testID={`${testID}-open`}
        accessibilityRole="button"
        accessibilityLabel={[
          `${tile.title}, ${tile.subtitle}.`,
          `${look.label}.`,
          text.hasReading ? `${text.big}.` : '',
          `${text.meta}.`,
          text.progress ? `${text.progress}.` : '',
          text.next ? `${text.next}.` : '',
        ]
          .filter(Boolean)
          .join(' ')}
        accessibilityHint={openHint(tile, canEnter)}
        onPress={() => onOpen(tile, main)}
        scaleTo={0.98}
        style={{ gap: space.sm, minHeight: 56 }}
      >
        <View style={styles.head}>
          <IconCircle icon={formIcon(tile.icon)} tone="sky" />
          <View style={styles.titles}>
            <Text role="callout" tone="lagoon" testID={`${testID}-title`}>
              {tile.title}
            </Text>
            <Text role="caption" tone="muted">
              {tile.subtitle}
            </Text>
          </View>
        </View>
        <Text role={text.big.length > 16 ? 'callout' : 'title2'} tone={text.hasReading ? 'text' : 'muted'} tabular testID={`${testID}-reading`}>
          {text.big}
        </Text>
        <Text role="subhead" tone="muted" testID={`${testID}-meta`}>
          {text.meta}
        </Text>
        {text.progress ? (
          <Text role="subhead" tone="text" tabular testID={`${testID}-progress`}>
            {text.progress}
          </Text>
        ) : null}
        {text.next ? (
          <Text role="subhead" tone="lagoon" testID={`${testID}-next`}>
            {text.next}
          </Text>
        ) : null}
      </PressableScale>

      <View style={styles.foot}>
        <View style={styles.status}>
          <Pill testID={`${testID}-status`} label={look.label} icon={look.icon} tone={look.tone} />
        </View>
        {tile.record ? (
          <PressableScale
            testID={`${testID}-record`}
            accessibilityRole="button"
            accessibilityLabel={`Lines and history of ${tile.title}`}
            onPress={() => onRecord(tile)}
            scaleTo={0.92}
            style={styles.icon}
          >
            <Icon name="history" size={22} color={color.lagoon} />
          </PressableScale>
        ) : null}
        <PressableScale
          testID={`${testID}-sheet`}
          accessibilityRole="button"
          accessibilityLabel={`Month sheet of ${tile.title}`}
          onPress={() => onSheet(tile)}
          scaleTo={0.92}
          style={styles.icon}
        >
          <Icon name="cal" size={22} color={color.lagoon} />
        </PressableScale>
      </View>

      {waiting ? (
        <View style={styles.status}>
          <Pill testID={`${testID}-waiting`} label={WAITING_LABEL} icon="clock" tone="sky" />
        </View>
      ) : null}

      {lines
        .filter((line) => line.refused)
        .map((line) => (
          <View key={line.entry.id} style={{ gap: space.sm }} testID={`${testID}-refused-${line.entry.id}`}>
            <Banner tone="danger" icon="alert" title={refusal(line.entry.id) ?? REFUSED_FALLBACK} message={`${periodLabel(tile.cadence, tile.date)} · still editable`} />
            <View style={styles.actions}>
              <Button testID={`${testID}-fix-${line.entry.id}`} label={FIX_LABEL} size="sm" variant="secondary" onPress={() => onFix(line, tile)} />
              <Button testID={`${testID}-dismiss-${line.entry.id}`} label="Dismiss" size="sm" variant="tinted" onPress={() => onDismiss(line)} />
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

export interface TileGridProps extends Omit<TileCardProps, 'tile' | 'lines' | 'canEnter'> {
  tiles: readonly FsmsTile[];
  /** The lines in the outbox for a tile. */
  linesOf: (tile: FsmsTile) => readonly QueuedLine[];
  canEnterTile: (tile: FsmsTile) => boolean;
  testID?: string;
}

/**
 * The tiles of the board in their sections, two to a row. A section is a heading and its tiles. The cells grow to fill the row, so
 * a section with an odd number of tiles gets an empty cell beside its last tile: the lone tile keeps its half of the width and the
 * grid stays straight.
 */
export function TileGrid({ tiles, linesOf, canEnterTile, testID = 'fsms-tiles', ...card }: TileGridProps) {
  const { space } = useTheme();
  const groups = groupTiles(tiles);
  return (
    <View testID={testID} style={{ gap: space.lg }}>
      {groups.map((group) => (
        <View key={group.title} style={{ gap: space.sm }} testID={`${testID}-group-${group.title}`}>
          <Text role="section" tone="lagoon" accessibilityRole="header">
            {group.title}
          </Text>
          <View style={styles.grid}>
            {group.tiles.map((tile) => (
              <View key={tile.key} style={styles.cell}>
                <TileCard tile={tile} lines={linesOf(tile)} canEnter={canEnterTile(tile)} {...card} />
              </View>
            ))}
            {group.tiles.length % 2 === 1 ? (
              <View style={styles.cell} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={`${testID}-filler`} />
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  cell: { flexGrow: 1, flexBasis: '47%', minWidth: 150 },
  card: { marginHorizontal: 0, flex: 1 },
  inner: { gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  titles: { flex: 1, gap: 2 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  status: { flex: 1, alignItems: 'flex-start' },
  icon: { width: spacing.hit, height: spacing.hit, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
