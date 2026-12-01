/**
 * Gallery entries for the layout components. The dev gallery (F-APP-11) lists every stories array; each story renders
 * inside the gallery's ThemeProvider, so it shows in light and dark. The screens in the stories sit in a framed box
 * with no safe-area insets, so the NavBar sits at the top of the box and not under a status bar. The people are made up.
 */
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Avatar } from '@/ui/display/Avatar';
import { Pill } from '@/ui/display/Pill';
import { Badge } from '@/ui/primitives/Badge';
import { Text } from '@/ui/primitives/Text';
import type { Story } from '@/ui/primitives/stories';
import { useTheme } from '@/ui/theme';

import { Card } from './Card';
import { Group } from './Group';
import { NavBar } from './NavBar';
import { Row } from './Row';
import { Screen, useScreenScroll } from './Screen';
import { Section } from './Section';
import { Separator } from './Separator';

const NO_INSETS = { frame: { x: 0, y: 0, width: 360, height: 440 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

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

/** A phone-sized box for a Screen, with no insets of its own. */
function Frame({ height = 440, children }: { height?: number; children: React.ReactNode }) {
  const { color, radius } = useTheme();
  return (
    <View style={{ height, borderRadius: radius.card, overflow: 'hidden', borderWidth: 1, borderColor: color.sep }}>
      <SafeAreaProvider initialMetrics={NO_INSETS}>{children}</SafeAreaProvider>
    </View>
  );
}

/** Enough rows to scroll, in two cards. */
function Content() {
  const [taps, setTaps] = useState(0);
  return (
    <>
      <Group>
        <Section title="Needs you" aside={`${taps} opened`}>
          <Card>
            <Row
              icon="exit"
              iconTone="sand"
              title="3 exit passes waiting"
              subtitle="Alex, Sam, Robin"
              trailing={<Badge count={3} />}
              onPress={() => setTaps((n) => n + 1)}
            />
            <Row icon="gate" iconTone="sand" title="1 gate pass" subtitle="Supplier boat, 15:30" trailing={<Badge count={1} />} onPress={() => setTaps((n) => n + 1)} />
          </Card>
        </Section>
      </Group>
      <Group footer="These come from the sample data.">
        <Section title="Settings" variant="small">
          <Card>
            <Row icon="key" title="Passkeys" subtitle="This phone" trailing={<Pill tone="teal" icon="check" label="On" />} onPress={() => setTaps((n) => n + 1)} />
            <Row icon="lock" title="PIN" subtitle="On this phone" value="4 digits" onPress={() => setTaps((n) => n + 1)} />
            <Row icon="gear" title="Language" value="English" onPress={() => setTaps((n) => n + 1)} />
          </Card>
        </Section>
      </Group>
      <Group>
        <Section title="Recent">
          <Card>
            {['Alex Example', 'Sam Sample', 'Robin Test', 'Kim Demo'].map((name) => (
              <Row key={name} leading={<Avatar name={name} />} separatorInset={72} title={name} subtitle="Front office" />
            ))}
          </Card>
        </Section>
      </Group>
    </>
  );
}

function ScreenStory() {
  const [refreshes, setRefreshes] = useState(0);
  const refresh = () =>
    new Promise<void>((resolve) => {
      setTimeout(() => {
        setRefreshes((n) => n + 1);
        resolve();
      }, 800);
    });
  return (
    <Block title={`A scrolling Screen with pull to refresh (refreshed ${refreshes} times). Pull down to try it.`}>
      <Frame>
        <Screen onRefresh={refresh} edges={['bottom']}>
          <View style={{ height: 12 }} />
          <Content />
        </Screen>
      </Frame>
    </Block>
  );
}

const PEOPLE = ['Alex Example', 'Sam Sample', 'Robin Test', 'Kim Demo', 'Lee Mock', 'Jo Placeholder', 'Max Fixture', 'Pat Dummy'];

/** A list that scrolls by itself: it pads its content by the Screen's contentInset and reports its scroll to the NavBar. */
function PeopleList() {
  const scroll = useScreenScroll();
  const theme = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 800);
  };
  return (
    <Animated.FlatList
      data={PEOPLE}
      keyExtractor={(name) => name}
      onScroll={scroll?.scrollHandler}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingTop: scroll?.contentInset.top ?? 0, paddingBottom: scroll?.contentInset.bottom ?? 0 }}
      ItemSeparatorComponent={() => <Separator inset={72} />}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refresh}
          tintColor={theme.color.muted}
          colors={[theme.color.skyInk]}
          progressBackgroundColor={theme.color.card}
          progressViewOffset={scroll?.navHeight ?? 0}
        />
      }
      renderItem={({ item }) => (
        <View style={{ backgroundColor: theme.color.card }}>
          <Row leading={<Avatar name={item} />} title={item} subtitle="Front office" />
        </View>
      )}
    />
  );
}

function ListScreenStory() {
  return (
    <Block title='A Screen with scroll="list": the list scrolls by itself, runs under the bar and the 40 pt bottom room, and pads its own rows'>
      <Frame>
        <Screen scroll="list" bottomInset={40} navBar={<NavBar title="People" largeTitle />}>
          <PeopleList />
        </Screen>
      </Frame>
    </Block>
  );
}

function NavBarStory() {
  const [log, setLog] = useState('Nothing pressed');
  return (
    <View>
      <Block title="Large title: scroll up and it collapses into a glass bar with the title in the middle">
        <Frame>
          <Screen
            edges={['bottom']}
            navBar={
              <NavBar
                title="Approvals"
                subtitle="Waiting for you today"
                largeTitle
                leading={{ icon: 'chev-l', label: 'Back', onPress: () => setLog('Back') }}
                trailing={[
                  { icon: 'bell', label: 'Notifications, 3 unread', badge: 3, onPress: () => setLog('Bell') },
                  { icon: 'search', label: 'Search', onPress: () => setLog('Search') },
                ]}
              />
            }
          >
            <Content />
          </Screen>
        </Frame>
      </Block>
      <Block title="Standard bar: the title is in the middle from the start; the glass still appears on scroll">
        <Frame>
          <Screen
            edges={['bottom']}
            navBar={
              <NavBar
                title="Sign-in methods"
                leading={{ icon: 'chev-l', label: 'Back', onPress: () => setLog('Back') }}
                trailing={{ label: 'Mark all read', onPress: () => setLog('Mark all read') }}
              />
            }
          >
            <Content />
          </Screen>
        </Frame>
      </Block>
      <Text role="caption" tone="muted">
        {log}
      </Text>
    </View>
  );
}

function SectionStory() {
  return (
    <View>
      <Block title="Large heading with an aside">
        <Section title="Resort today" aside="as of 09:41" />
      </Block>
      <Block title="Large heading with an action">
        <Section title="Devices" action={{ label: 'Just now', icon: 'refresh', onPress: () => {} }} />
      </Block>
      <Block title="Small capitals heading">
        <Section title="On this phone" variant="small" />
      </Block>
    </View>
  );
}

function GroupCardStory() {
  const { color } = useTheme();
  return (
    <View style={{ backgroundColor: color.bg, marginHorizontal: -16, paddingVertical: 16 }}>
      <Group footer="A group has the 16 pt side margins and 26 pt below; the note sits under the card.">
        <Section title="Card of rows">
          <Card>
            <Row icon="wifi" title="Staff Wi-Fi" subtitle="Works on 2 devices" onPress={() => {}} />
            <Row icon="phone" title="Devices" value="2 of 3" onPress={() => {}} />
            <Row title="No icon: the line starts at 16" onPress={() => {}} />
          </Card>
        </Section>
      </Group>
      <Group>
        <Card padded>
          <Text role="callout">A padded card holds text or a form instead of rows.</Text>
        </Card>
      </Group>
    </View>
  );
}

function RowStory() {
  const [presses, setPresses] = useState(0);
  return (
    <Block title={`Rows in a card (pressed ${presses} times)`}>
      <Card>
        <Row icon="exit" iconTone="sand" title="Pressable, with a subtitle" subtitle="Turns grey while held" onPress={() => setPresses((n) => n + 1)} />
        <Row icon="key" iconTone="sky" title="Value and chevron" value="1 passkey" onPress={() => setPresses((n) => n + 1)} />
        <Row icon="shield" iconTone="teal" title="Pill before the chevron" trailing={<Pill tone="teal" icon="check" label="Connected" />} onPress={() => setPresses((n) => n + 1)} />
        <Row icon="bell" title="Badge" trailing={<Badge count={7} />} onPress={() => setPresses((n) => n + 1)} />
        <Row icon="info" title="Not pressable" subtitle="Plain content, no chevron, no button role" />
        <Row icon="lock" title="Disabled" subtitle="Needs a connection" onPress={() => {}} disabled />
        <Row icon="logout" title="Sign out" destructive onPress={() => setPresses((n) => n + 1)} chevron={false} />
        <Row title="A long title that wraps onto a second line when the text is large, and the row grows with it" subtitle="No fixed height anywhere" onPress={() => setPresses((n) => n + 1)} />
      </Card>
    </Block>
  );
}

function SeparatorStory() {
  const { color } = useTheme();
  return (
    <Block title="Inset 64 (default), 16 and 0">
      <View style={{ backgroundColor: color.card, borderRadius: 18, paddingVertical: 12 }}>
        <Separator />
        <View style={{ height: 12 }} />
        <Separator inset={16} />
        <View style={{ height: 12 }} />
        <Separator inset={0} />
      </View>
    </Block>
  );
}

export const stories: Story[] = [
  { id: 'layout-screen', title: 'Screen', render: () => <ScreenStory /> },
  { id: 'layout-screen-list', title: 'Screen with a list', render: () => <ListScreenStory /> },
  { id: 'layout-nav-bar', title: 'NavBar', render: () => <NavBarStory /> },
  { id: 'layout-section', title: 'Section', render: () => <SectionStory /> },
  { id: 'layout-group-card', title: 'Group and Card', render: () => <GroupCardStory /> },
  { id: 'layout-row', title: 'Row', render: () => <RowStory /> },
  { id: 'layout-separator', title: 'Separator', render: () => <SeparatorStory /> },
];
