/**
 * Gallery entries for the overlays. The dev gallery (F-APP-11) lists every stories array; each story renders inside
 * the gallery's ThemeProvider, under the app's SheetHost and ToastHost, so the buttons below open real sheets, action
 * sheets and toasts, in light and dark.
 */
import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Text } from '@/ui/primitives';
import type { Story } from '@/ui/primitives/stories';
import { useTheme } from '@/ui/theme';

import { ActionSheet } from './ActionSheet';
import { FloatingActionBar } from './FloatingActionBar';
import { Sheet, useSheet } from './Sheet';
import { TabBarView, type TabBarTab } from './TabBar';
import { confirm } from './confirm';
import { toast } from './toast';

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

function SheetBody({ lines = 3 }: { lines?: number }) {
  const { dismiss, snapTo } = useSheet();
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.md }}>
      {Array.from({ length: lines }, (_, index) => (
        <Text key={index} tone="muted">
          A sentence of content inside the sheet. It scrolls when it is taller than the sheet.
        </Text>
      ))}
      <View style={styles.row}>
        <Button label="Make it large" variant="tinted" size="sm" onPress={() => snapTo('large')} />
        <Button label="Done" size="sm" onPress={dismiss} />
      </View>
    </View>
  );
}

function SheetStory() {
  const [open, setOpen] = useState(false);
  const opener = useRef<View>(null);
  const sheet = useSheet();
  return (
    <View>
      <Block title="A sheet with a grabber: drag it, tap the dark area outside or the close button to close it. Focus returns here.">
        <View ref={opener} collapsable={false} style={styles.row}>
          <Button label="Open a sheet" onPress={() => setOpen(true)} />
          <Button
            label="Open one that must be finished"
            variant="secondary"
            onPress={() =>
              sheet.present({
                title: 'Set a new PIN',
                subtitle: 'You cannot close this until it is done.',
                dismissible: false,
                detents: ['fit'],
                children: <SheetBody lines={1} />,
              })
            }
          />
        </View>
      </Block>
      <Block title="Opening a sheet closes any toast. One sheet at a time.">
        <Button label="Show a toast" variant="secondary" onPress={() => toast({ message: 'Now open a sheet: this toast closes' })} />
      </Block>
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title="Reject this exit pass?"
        subtitle="They will see your reason in CoraFlow."
        opener={opener}
      >
        <SheetBody lines={8} />
      </Sheet>
    </View>
  );
}

function ActionSheetStory() {
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState('Nothing chosen yet');
  return (
    <View>
      <Block title="An action sheet with a message and three actions">
        <Button label="Export" variant="secondary" onPress={() => setOpen(true)} />
        <Text tone="muted">{answer}</Text>
        <ActionSheet
          visible={open}
          onClose={() => setOpen(false)}
          title="Export all staff"
          message="Choose a format."
          actions={[
            { label: 'Excel', icon: 'share', onPress: () => setAnswer('Excel chosen') },
            { label: 'CSV', onPress: () => setAnswer('CSV chosen') },
            { label: 'Remove list', destructive: true, onPress: () => setAnswer('Remove chosen') },
          ]}
        />
      </Block>
      <Block title="confirm() resolves true or false">
        <View style={styles.row}>
          <Button
            label="Sign out"
            variant="danger"
            onPress={async () => {
              const yes = await confirm({
                title: 'Sign out of CoraFlow?',
                message: 'PIN and Face ID unlock stop working here until you sign in again.',
                confirmLabel: 'Sign out',
                destructive: true,
              });
              setAnswer(yes ? 'Signed out (pretend)' : 'Stayed signed in');
            }}
          />
          <Button
            label="Plain confirm"
            variant="secondary"
            onPress={async () => setAnswer((await confirm({ message: 'Send the report to your head of department?', confirmLabel: 'Send' })) ? 'Sent' : 'Not sent')}
          />
        </View>
      </Block>
    </View>
  );
}

function ToastStory() {
  const [log, setLog] = useState('');
  return (
    <View>
      <Block title="Toasts show above the tab bar, one at a time, and are read out by screen readers">
        <View style={styles.row}>
          <Button label="Saved" size="sm" variant="secondary" onPress={() => toast({ message: 'Saved' })} />
          <Button
            label="Failed"
            size="sm"
            variant="secondary"
            onPress={() => toast({ message: "Couldn't save. Check your connection.", tone: 'danger' })}
          />
          <Button label="Note" size="sm" variant="secondary" onPress={() => toast({ message: 'Your code was copied', tone: 'info' })} />
        </View>
      </Block>
      <Block title="Undo: 5 seconds, then it is final">
        <Button
          label="Approve"
          onPress={() => {
            setLog('');
            toast.undo('Approved', () => setLog('Undone: nothing was sent'), {
              onDismiss: (reason) => {
                if (reason === 'timeout') setLog('Time is up: it would be sent now');
              },
            });
          }}
        />
        <Text tone="muted">{log}</Text>
      </Block>
    </View>
  );
}

function FloatingActionBarStory() {
  const theme = useTheme();
  const [state, setState] = useState<'idle' | 'saving'>('idle');
  return (
    <Block title="Glass bar with two actions; it floats over the content of a detail screen">
      <View style={[styles.stage, { backgroundColor: theme.color.bg, borderRadius: theme.radius.card }]}>
        <Text tone="muted" style={styles.stageText}>
          Content scrolls under the bar.
        </Text>
        <FloatingActionBar
          bottom={12}
          secondary={{ label: 'Reject', variant: 'secondary', onPress: () => toast({ message: 'Rejected', tone: 'danger' }) }}
          primary={{
            label: 'Approve',
            loading: state === 'saving',
            loadingLabel: 'Approving',
            onPress: () => {
              setState('saving');
              setTimeout(() => setState('idle'), 1200);
            },
          }}
        />
      </View>
    </Block>
  );
}

const TABS: TabBarTab[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'feed', label: 'Feed', icon: 'feed' },
  { key: 'apps', label: 'Apps', icon: 'apps' },
  { key: 'inbox', label: 'Inbox', icon: 'inbox', badge: 4 },
  { key: 'me', label: 'Me', icon: 'me' },
];

function TabBarStory() {
  const theme = useTheme();
  const [active, setActive] = useState('home');
  const [note, setNote] = useState('Tap a tab; tap the current one again');
  return (
    <Block title="The floating tab bar: the lens slides, the current tab is filled, Inbox has the badge">
      <View style={[styles.tabStage, { backgroundColor: theme.color.bg, borderRadius: theme.radius.card }]}>
        <Text tone="muted" style={styles.stageText}>
          {note}
        </Text>
        <TabBarView
          tabs={TABS}
          activeKey={active}
          bottom={12}
          onTabPress={(key) => {
            setActive(key);
            setNote(`Went to ${key}`);
          }}
          onActiveTabPress={(key) => setNote(`Scroll ${key} to top`)}
        />
      </View>
    </Block>
  );
}

export const stories: Story[] = [
  { id: 'overlays-sheet', title: 'Sheet', render: () => <SheetStory /> },
  { id: 'overlays-action-sheet', title: 'ActionSheet and confirm', render: () => <ActionSheetStory /> },
  { id: 'overlays-toast', title: 'Toast', render: () => <ToastStory /> },
  { id: 'overlays-floating-action-bar', title: 'FloatingActionBar', render: () => <FloatingActionBarStory /> },
  { id: 'overlays-tab-bar', title: 'TabBar', render: () => <TabBarStory /> },
];

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  stage: { height: 140, overflow: 'hidden' },
  tabStage: { height: 110, overflow: 'hidden' },
  stageText: { padding: 16 },
});
