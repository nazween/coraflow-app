/**
 * Gallery entries for the signature pieces. The dev gallery (F-APP-11) lists every stories array; each story renders
 * inside the gallery's ThemeProvider, so it shows in light and dark. The sky story has a control for choosing a sky:
 * the app has none, the sky there follows the clock. The people and numbers are made up.
 */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Segmented } from '@/ui/controls/Segmented';
import { SearchField } from '@/ui/controls/SearchField';
import { Button } from '@/ui/primitives/Button';
import { Text } from '@/ui/primitives/Text';
import type { Story } from '@/ui/primitives/stories';
import { useTheme, type SkyName } from '@/ui/theme';

import { CountUp, formatCount } from './CountUp';
import { Gauge } from './Gauge';
import { QuickActionGrid, type QuickActionItem } from './QuickActionGrid';
import { Sky, SkyGreeting } from './Sky';
import { Tile, matchRange } from './Tile';
import { Widget, WidgetGrid } from './Widget';

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.sm, marginBottom: theme.space.xl }}>
      <Text role="caption" tone="muted">
        {title}
      </Text>
      {children}
    </View>
  );
}

type SkyChoice = 'auto' | SkyName;

function SkyStory() {
  const [choice, setChoice] = useState<SkyChoice>('auto');
  return (
    <View>
      <Block title="The app has no control for this: the sky follows the phone's clock in Maldives time (morning 05:30, midday 11:00, evening 17:00). Pick one here to look at it.">
        <Segmented
          accessibilityLabel="Sky"
          value={choice}
          onChange={(value) => setChoice(value as SkyChoice)}
          options={[
            { value: 'auto', label: 'Clock' },
            { value: 'morning', label: 'Morning' },
            { value: 'midday', label: 'Midday' },
            { value: 'evening', label: 'Evening' },
          ]}
        />
      </Block>
      <Sky name={choice === 'auto' ? undefined : choice} underNavBar={false} style={styles.sky}>
        <SkyGreeting name="Alex" line="Front Office, 07:00 to 16:00" lineIcon="clock" />
      </Sky>
    </View>
  );
}

function CountUpStory() {
  const [run, setRun] = useState(1);
  const [value, setValue] = useState(1234);
  return (
    <View>
      <Block title="Counts up in 500 ms with equal-width digits; the label a screen reader hears is the final number">
        <View style={styles.row}>
          <CountUp key={`a-${run}`} value={value} />
          <CountUp key={`b-${run}`} value={5120} role="numeralXL" format={(n) => `$${formatCount(n / 100, 2)}`} />
          <CountUp key={`c-${run}`} value={61} role="title" tone="tealInk" format={(n) => `${Math.round(n)}%`} />
        </View>
        <View style={styles.row}>
          <Button
            label="Count again"
            variant="tinted"
            size="sm"
            onPress={() => {
              setValue((current) => (current === 1234 ? 87 : 1234));
              setRun((current) => current + 1);
            }}
          />
          <Button label="Change the number" variant="secondary" size="sm" onPress={() => setValue((current) => current + 100)} />
        </View>
      </Block>
    </View>
  );
}

const GAUGE_STEPS = [
  { value: '40', label: '40%' },
  { value: '85', label: '85%' },
  { value: '120', label: '120%' },
];

function GaugeStory() {
  const [percent, setPercent] = useState('40');
  const used = Number(percent);
  return (
    <View>
      <Block title="Teal below 80%, coral from 80%, red from 100%. The tick marks 80%. The label carries the value and the words.">
        <Segmented accessibilityLabel="Amount used" value={percent} onChange={setPercent} options={GAUGE_STEPS} />
        <CountUp value={used * 60} role="numeralXL" format={(n) => `$${formatCount(n / 100, 2)}`} />
        <Gauge value={used} max={100} accessibilityLabel={`${used} percent of your 60 dollar limit used`} />
        <Text role="subhead" tone="muted" tabular>
          {`${used}% of your $60 limit`}
        </Text>
      </Block>
    </View>
  );
}

function WidgetStory() {
  const [presses, setPresses] = useState(0);
  const press = () => setPresses((n) => n + 1);
  return (
    <View>
      <Block title={`Resort today: cards press to 0.97 (${presses} presses so far)`}>
        <WidgetGrid>
          <Widget icon="exit" label="Exit passes" value={14} caption="waiting for you" attention opens="Exit passes" onPress={press} />
          <Widget icon="people" label="Employees" value={268} caption="active staff" opens="Employees" onPress={press} />
          <Widget icon="book" label="City ledger" value={512000} formatValue={(n) => `$${formatCount(n / 100, 2)}`} caption="this period" opens="City ledger" onPress={press} />
          <Widget icon="trophy" label="League" value="Semifinal" caption="National League" opens="National League" onPress={press} />
          <Widget icon="hk" label="Housekeeping" value={61} unit="%" spokenValue="61 percent" caption="38 of 62 villas done" progress={0.61} opens="Housekeeping" onPress={press} />
          <Widget icon="tasks" label="Tasks" value={0} caption="nothing open" opens="Tasks" onPress={press} />
        </WidgetGrid>
      </Block>
      <Block title="Loading, and a card that failed (its press is the retry)">
        <WidgetGrid>
          <Widget icon="people" label="Employees" state="loading" />
          <Widget icon="clip" label="Open audits" state="error" onPress={press} />
        </WidgetGrid>
      </Block>
      <Block title="Proposed, not on the web today: a dashed outline and smaller numbers">
        <WidgetGrid>
          <Widget icon="plane" label="Departures" value={9} caption="leaving today" proposed onPress={press} />
          <Widget icon="book" label="Ledger alerts" value={5} caption="staff near their limit" attention proposed onPress={press} />
          <Widget icon="hk" label="Housekeeping" value={61} unit="%" caption="38 of 62 villas done" progress={0.61} proposed onPress={press} />
          <Widget icon="bed" label="My room" value="B-214" caption="Block B" proposed onPress={press} />
        </WidgetGrid>
      </Block>
    </View>
  );
}

const TILES = [
  { icon: 'wifi', label: 'WiFi' },
  { icon: 'exit', label: 'Exit pass' },
  { icon: 'gate', label: 'Gate pass' },
  { icon: 'buggy', label: 'Buggy' },
  { icon: 'map', label: 'Trips' },
  { icon: 'ticket', label: 'Events' },
  { icon: 'sparkle', label: 'Activities' },
  { icon: 'cal', label: 'Calendar' },
] as const;

function TileStory() {
  const [query, setQuery] = useState('pa');
  const shown = TILES.filter((tile) => query.trim() === '' || matchRange(tile.label, query) !== null);
  return (
    <Block title="Type to search: the part of a name that matches is underlined">
      <SearchField value={query} onChange={setQuery} placeholder="Search apps" />
      <View style={styles.tiles}>
        {shown.map((tile) => (
          <Tile key={tile.label} icon={tile.icon} label={tile.label} query={query} style={styles.tile} />
        ))}
      </View>
      {shown.length === 0 ? (
        <Text tone="muted" role="subhead">
          Nothing matches that
        </Text>
      ) : null}
    </Block>
  );
}

const QUICK_ACTIONS: QuickActionItem[] = [
  { id: 'wifi', label: 'WiFi code', icon: 'wifi' },
  { id: 'exit', label: 'Exit pass', icon: 'exit' },
  { id: 'buggy', label: 'Buggy', icon: 'buggy' },
  { id: 'room', label: 'My room', icon: 'bed', badge: 2 },
];

function QuickActionStory() {
  const [items, setItems] = useState(QUICK_ACTIONS);
  const [last, setLast] = useState('Nothing pressed yet');
  return (
    <Block title="Hold a tile for 380 ms until it lifts, drag it, let go. With a screen reader use Move left and Move right.">
      <QuickActionGrid
        items={items}
        onPress={(id) => setLast(`Pressed ${id}`)}
        onReorder={(order) => setItems((current) => order.map((id) => current.find((item) => item.id === id) ?? current[0]))}
      />
      <Text role="subhead" tone="muted">
        {`Order: ${items.map((item) => item.id).join(', ')}`}
      </Text>
      <Text role="subhead" tone="muted">
        {last}
      </Text>
    </Block>
  );
}

export const stories: Story[] = [
  { id: 'signature-sky', title: 'Sky', render: () => <SkyStory /> },
  { id: 'signature-count-up', title: 'CountUp', render: () => <CountUpStory /> },
  { id: 'signature-gauge', title: 'Gauge', render: () => <GaugeStory /> },
  { id: 'signature-widget', title: 'Widget', render: () => <WidgetStory /> },
  { id: 'signature-tile', title: 'Tile', render: () => <TileStory /> },
  { id: 'signature-quick-actions', title: 'QuickActionTile', render: () => <QuickActionStory /> },
];

const styles = StyleSheet.create({
  sky: { marginHorizontal: -16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { width: '25%' },
});
