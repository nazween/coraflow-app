/**
 * Gallery entries for the date and calendar kit: the month grid, the agenda list and the three fields. The dev gallery lists
 * every stories array; each story renders inside the gallery's ThemeProvider, so it shows in light and dark. The people and
 * the things on the agenda are made up, and every date is counted from today in Maldives.
 */
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Card, Row, Text, useTheme, type Story } from '@/ui';

import { AgendaList } from './AgendaList';
import { DateField } from './DateField';
import { DateTimeField } from './DateTimeField';
import { MonthGrid, type DayMark } from './MonthGrid';
import { addDays, formatDate, formatDateTime, formatLong, formatRange, toIso, todayYmd, ymd } from './mvt';
import { TimeField } from './TimeField';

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

/** A day counted from today. */
const inDays = (n: number) => ymd(addDays(todayYmd(), n));

function MonthGridStory() {
  const theme = useTheme();
  const [selected, setSelected] = useState<string | null>(inDays(2));
  const marks = useMemo<Record<string, DayMark>>(
    () => ({
      [inDays(0)]: { count: 1, colors: [theme.color.teal] },
      [inDays(2)]: { count: 2, colors: [theme.color.coral, theme.color.skyInk] },
      [inDays(3)]: { count: 4, colors: [theme.color.coral, theme.color.teal, theme.color.pink, theme.color.skyInk] },
      [inDays(9)]: { count: 3 },
    }),
    [theme.color],
  );
  return (
    <>
      <Block title="Six rows of seven 44 pt days; swipe or use the chevrons">
        <Card padded>
          <MonthGrid selected={selected} onSelect={setSelected} marks={marks} />
        </Card>
        <Text role="caption" tone="muted">
          {selected ? `Chosen: ${formatLong(selected)}` : 'No day chosen'}
        </Text>
      </Block>
      <Block title="Earliest and latest day, and a day to drop on">
        <Card padded>
          <MonthGrid selected={selected} onSelect={setSelected} minDate={inDays(-3)} maxDate={inDays(20)} highlightDay={inDays(6)} />
        </Card>
      </Block>
    </>
  );
}

interface Entry {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
}

function AgendaListStory() {
  const entries = useMemo<Entry[]>(() => {
    const at = (offset: number, hh: number, mm = 0) => {
      const day = addDays(todayYmd(), offset);
      return toIso({ y: day.y, m: day.m, d: day.d, hh, mm });
    };
    return [
      { id: 'e1', title: 'Morning yoga', startsAt: at(0, 6, 30), endsAt: at(0, 7, 30) },
      { id: 'e2', title: 'Snorkel trip', startsAt: at(0, 14), endsAt: at(0, 16) },
      { id: 'e3', title: 'Team lunch', startsAt: at(1, 12, 30), endsAt: null },
      { id: 'e4', title: 'Beach cleanup', startsAt: at(3, 8), endsAt: at(3, 9, 30) },
    ];
  }, []);
  const days = useMemo(() => [0, 1, 2, 3].map(inDays), []);
  return (
    <Block title="Days under sticky headers, with an empty-day message (shown unscrolled here)">
      <Card>
        <AgendaList<Entry>
          items={entries}
          days={days}
          getDay={(entry) => entry.startsAt}
          keyExtractor={(entry) => entry.id}
          scrollEnabled={false}
          renderItem={(entry) => <Row title={entry.title} subtitle={formatRange(entry.startsAt, entry.endsAt)} chevron={false} />}
        />
      </Card>
    </Block>
  );
}

function DateFieldStory() {
  const [start, setStart] = useState(inDays(3));
  const [end, setEnd] = useState('');
  const [other, setOther] = useState('');
  return (
    <>
      <Block title="Opens a sheet with the month grid, Today and Done">
        <DateField label="Start date" value={start} onChange={setStart} minDate={todayYmd()} hint="From today onwards" />
        <DateField label="Return date" value={end} onChange={setEnd} clearable minDate={start} />
        <Text role="caption" tone="muted">
          {start ? `Start: ${formatDate(start)}` : 'No start date'}
        </Text>
      </Block>
      <Block title="Error and disabled">
        <DateField label="Birthday" value={other} onChange={setOther} error="Choose a date" />
        <DateField label="Locked" value={start} onChange={() => {}} disabled />
      </Block>
    </>
  );
}

function TimeFieldStory() {
  const [pickup, setPickup] = useState('07:30');
  const [back, setBack] = useState('');
  return (
    <>
      <Block title="Opens a sheet with hours and minutes in 5-minute steps, or Type it">
        <TimeField label="Pick-up time" value={pickup} onChange={setPickup} />
        <TimeField label="Back by" value={back} onChange={setBack} minTime={pickup} clearable hint="Not before the pick-up" />
      </Block>
      <Block title="Error and disabled">
        <TimeField label="Reminder" value="" onChange={() => {}} error="Choose a time" />
        <TimeField label="Locked" value="09:00" onChange={() => {}} disabled />
      </Block>
    </>
  );
}

function DateTimeFieldStory() {
  const [leaves, setLeaves] = useState(() => {
    const day = addDays(todayYmd(), 1);
    return toIso({ y: day.y, m: day.m, d: day.d, hh: 9, mm: 30 });
  });
  const [returns, setReturns] = useState('');
  return (
    <>
      <Block title="One sheet with the month grid and the time wheel">
        <DateTimeField label="Leaving" value={leaves} onChange={setLeaves} />
        <DateTimeField label="Returning" value={returns} onChange={setReturns} minDate={leaves} clearable hint="Not before leaving" />
        <Text role="caption" tone="muted">
          {leaves ? `Leaving: ${formatDateTime(leaves)}` : 'Not set'}
        </Text>
      </Block>
      <Block title="Error and disabled">
        <DateTimeField label="Arrival" value="" onChange={() => {}} error="Choose when you arrive" />
        <DateTimeField label="Locked" value={leaves} onChange={() => {}} disabled />
      </Block>
    </>
  );
}

export const stories: Story[] = [
  { id: 'datetime-month-grid', title: 'MonthGrid', render: () => <MonthGridStory /> },
  { id: 'datetime-agenda-list', title: 'AgendaList', render: () => <AgendaListStory /> },
  { id: 'datetime-date-field', title: 'DateField', render: () => <DateFieldStory /> },
  { id: 'datetime-time-field', title: 'TimeField', render: () => <TimeFieldStory /> },
  { id: 'datetime-datetime-field', title: 'DateTimeField', render: () => <DateTimeFieldStory /> },
];
