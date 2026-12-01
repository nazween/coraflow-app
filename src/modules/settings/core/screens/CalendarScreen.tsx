import React, { useRef } from 'react';
import type { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import { Card, Group, Row, Section, confirm, haptic, toast, type IconName } from '@/ui';

import { resetCalendar, saveCalendar } from '../api';
import { AccessGate, Frame, QueryBody } from '../components/Frame';
import { SwitchRow } from '../components/SwitchRow';
import {
  failureSentence,
  readBlock,
  refreshOverview,
  storeBlock,
  useCalendar,
  useSaveQueue,
  useSettingsClient,
  writeBlock,
} from '../hooks';
import { calendarKey, overviewKey } from '../keys';
import { calendarBody, calendarShown, type Calendar, type CalendarKey, type Overview } from '../schemas';

interface ItemDef {
  key: CalendarKey;
  title: string;
  subtitle: string;
  icon: IconName;
}

/** The five things the shared calendar can show (the website's labels and help lines). */
export const CALENDAR_ITEMS: readonly ItemDef[] = [
  { key: 'show_holidays', title: 'Holidays', subtitle: 'Show public and company holidays', icon: 'cal' },
  { key: 'show_birthdays', title: 'Birthdays', subtitle: 'Show employee birthdays', icon: 'heart' },
  { key: 'show_trips', title: 'Trips', subtitle: 'Show upcoming and past trips', icon: 'map' },
  { key: 'show_events', title: 'Events', subtitle: 'Show company events', icon: 'ticket' },
  { key: 'show_activities', title: 'Activities', subtitle: 'Show scheduled activities', icon: 'sparkle' },
];

/**
 * Calendar (SET-20): five switches that save as they are flipped. Every save sends all five values (a partial body is a 422
 * on the server, which would otherwise switch the missing ones off), built from the newest stored values, so two quick flips
 * cannot undo each other. "Reset to defaults" asks first and switches all five on. Everything needs a connection: offline,
 * the switches are grey and the saved values stay readable.
 */
export function CalendarScreen() {
  return (
    <AccessGate title="Calendar">
      <CalendarBody />
    </AccessGate>
  );
}

function CalendarBody() {
  const query = useCalendar();
  const client = useSettingsClient();
  const online = useIsOnline();
  const queue = useSaveQueue();
  const resetRow = useRef<View>(null);
  const resetting = useRef(false);

  /** Puts a saved block in the cache and tells the top list how many items show now. */
  const adopt = (saved: Calendar) => {
    storeBlock(client, calendarKey(), saved);
    writeBlock<Overview>(client, overviewKey(), (overview) => ({
      ...overview,
      calendar: { ...overview.calendar, shown: calendarShown(saved) },
    }));
    refreshOverview(client);
  };

  const save = (key: CalendarKey, next: boolean) =>
    queue(async () => {
      const current = readBlock<Calendar>(client, calendarKey());
      if (!current) throw new Error('The calendar settings are not loaded yet.');
      adopt(await saveCalendar(calendarBody(current, { [key]: next })));
    });

  const reset = async () => {
    if (resetting.current) return;
    resetting.current = true;
    try {
      const sure = await confirm({
        title: 'Reset the calendar?',
        message: 'All five items will show on the calendar again, for everyone.',
        confirmLabel: 'Reset',
        destructive: true,
        opener: resetRow,
      });
      if (!sure) return;
      try {
        // Through the same queue as the flips, so a reset never overlaps a flip that is still out.
        await queue(async () => adopt(await resetCalendar()));
        toast({ message: 'Calendar reset to defaults' });
      } catch (error) {
        haptic('error');
        toast({ message: failureSentence(error), tone: 'danger' });
      }
    } finally {
      resetting.current = false;
    }
  };

  return (
    <Frame testID="calendar-screen" title="Calendar" onRefresh={() => query.refetch()}>
      <QueryBody query={query} title="the calendar settings" rows={5}>
        {(values) => (
          <>
            <Group footer="Choose which items appear on the shared calendar. This applies to everyone.">
              <Section title="SHOW ON THE CALENDAR" variant="small">
                <Card testID="calendar-switches">
                  {CALENDAR_ITEMS.map((item) => (
                    <SwitchRow
                      key={item.key}
                      testID={`calendar-${item.key}`}
                      icon={item.icon}
                      title={item.title}
                      subtitle={item.subtitle}
                      value={values[item.key]}
                      disabled={!online}
                      onSave={(next) => save(item.key, next)}
                    />
                  ))}
                </Card>
              </Section>
            </Group>
            <Group>
              <Card>
                <Row
                  ref={resetRow}
                  testID="calendar-reset"
                  icon="undo"
                  title="Reset to defaults"
                  subtitle="Show all five items again"
                  disabled={!online}
                  onPress={() => void reset()}
                  accessibilityHint="Asks before it changes anything"
                />
              </Card>
            </Group>
          </>
        )}
      </QueryBody>
    </Frame>
  );
}
