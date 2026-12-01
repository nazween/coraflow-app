/**
 * Gallery entries for the operations kit: one per piece. The dev gallery lists every stories array; each story renders inside the
 * gallery's ThemeProvider, sheet host and toast host. The numbers and people here are made up.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';

import { createQueryClient, keys, type ApiFetcher } from '@/lib/query';
import { Button, Text, useTheme, type Story } from '@/ui';

import { BarChart } from './BarChart';
import { ExportButton } from './ExportButton';
import { LineChart } from './LineChart';
import { MonthStepper } from './MonthStepper';
import { PeriodStepper } from './PeriodStepper';
import { PhotoStrip, type StripPhoto } from './PhotoStrip';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad';
import { StatGrid } from './StatGrid';
import { legacyDayTime, toLegacyDateTime } from './legacyDates';
import {
  currentMonth,
  currentPeriodMonth,
  dayOfPeriod,
  daysInPeriod,
  periodBounds,
  periodCaption,
  periodLabel,
} from './period';
import { useDebouncedCallback } from './useDebouncedCallback';
import { useDraft } from './useDraft';
import { useLiveQuery } from './useLiveQuery';

function Gap({ children }: { children: React.ReactNode }) {
  const { space } = useTheme();
  return <View style={{ gap: space.lg }}>{children}</View>;
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <Text role="caption" tone="muted">
      {children}
    </Text>
  );
}

const WEEK = [
  { label: 'Mon', value: 4 },
  { label: 'Tue', value: 7 },
  { label: 'Wed', value: 10 },
  { label: 'Thu', value: 6 },
  { label: 'Fri', value: 9 },
  { label: 'Sat', value: 3 },
  { label: 'Sun', value: 0 },
];

const DEPARTMENTS = [
  { label: 'Front Office', value: 42 },
  { label: 'Housekeeping', value: 31 },
  { label: 'Food and Beverage', value: 27 },
  { label: 'Maintenance', value: 12 },
  { label: 'Spa', value: 6 },
];

const SCORES = [
  { label: 'W1', value: 78 },
  { label: 'W2', value: 82 },
  { label: 'W3', value: 74 },
  { label: 'W4', value: 88 },
  { label: 'W5', value: 91 },
  { label: 'W6', value: 86 },
];

const MONTH_DAYS = Array.from({ length: 30 }, (_, i) => ({ label: `${i + 1}`, value: 3 + ((i * 7) % 11) }));

function SignaturePadStory() {
  const pad = useRef<SignaturePadHandle>(null);
  const [report, setReport] = useState('Draw above with a finger.');
  return (
    <Gap>
      <SignaturePad
        ref={pad}
        onChange={(url) => setReport(url === null ? 'Cleared' : `PNG data URL of ${Math.round((url.length * 3) / 4 / 1024)} KB`)}
      />
      <Button
        size="sm"
        variant="tinted"
        label="Read the picture"
        onPress={() =>
          void pad.current?.toDataUrl().then(
            (url) => setReport(url === null ? 'Nothing drawn yet' : `toDataUrl: ${Math.round((url.length * 3) / 4 / 1024)} KB`),
            (error: Error) => setReport(error.message),
          )
        }
      />
      <Note>{report}</Note>
    </Gap>
  );
}

function PeriodStepperStory() {
  const [period, setPeriod] = useState(currentPeriodMonth());
  const [month, setMonth] = useState(currentMonth());
  const [listed, setListed] = useState('2026-09');
  return (
    <Gap>
      <PeriodStepper value={period} onChange={setPeriod} />
      <Note>{`Period ${period}: ${periodLabel(period, { year: true })}, ${daysInPeriod(period)} days. ${periodCaption(period)}`}</Note>
      <MonthStepper value={month} onChange={setMonth} />
      <MonthStepper value={listed} onChange={setListed} months={['2026-07', '2026-09', '2026-10', '2026-11']} caption="Months with data only" />
    </Gap>
  );
}

function ChartsStory() {
  return (
    <Gap>
      <Text role="subhead">Trips this week</Text>
      <BarChart data={WEEK} title="Trips this week" />
      <Text role="subhead">Trips by department</Text>
      <BarChart data={DEPARTMENTS} title="Trips by department" horizontal tone="teal" />
      <Text role="subhead">Score by week</Text>
      <LineChart data={SCORES} title="Score by week" min={0} max={100} formatValue={(v) => `${v}%`} />
      <Text role="subhead">A month of days (values left out, labels thinned)</Text>
      <LineChart data={MONTH_DAYS} title="Guests per day" tone="coral" />
    </Gap>
  );
}

function StatGridStory() {
  return (
    <StatGrid
      items={[
        { label: 'Trips', value: 42 },
        { label: 'Fuel', value: 310, unit: 'L', caption: 'this month' },
        { label: 'Cost', value: 1284.35, format: (n) => `$${n.toFixed(2)}` },
        { label: 'Guests', value: 118 },
        { label: 'Staff', value: 64 },
        { label: 'Refuelled', value: '2 times' },
      ]}
    />
  );
}

function ExportStory() {
  return (
    <Gap>
      <ExportButton label="Share as PDF" path="/gallery/example" query={{ format: 'pdf' }} fileName="Example.pdf" mime="application/pdf" />
      <ExportButton label="Export to Excel" path="/gallery/example" query={{ format: 'xlsx' }} fileName="Example.xlsx" tone="tinted" mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
      <Note>There is no such file on the portal, so a press shows the refusal of the server as a toast.</Note>
    </Gap>
  );
}

// A one-pixel PNG in two colours, so the strip has something to draw without a network.
const PIXEL_SKY = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNYcPsHAASSAnSLKs3uAAAAAElFTkSuQmCC';
const PIXEL_CORAL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4PDUeAARmAejJHniFAAAAAElFTkSuQmCC';

function PhotoStripStory() {
  const [photos, setPhotos] = useState<StripPhoto[]>([
    { id: 'p1', uri: PIXEL_SKY, caption: 'Test Person · 12 Nov · expires in 5 days' },
    { id: 'p2', uri: PIXEL_CORAL, state: 'uploading' },
    { id: 'p3', uri: PIXEL_SKY, state: 'failed' },
  ]);
  return (
    <PhotoStrip
      photos={photos}
      max={6}
      maxBytes={5 * 1024 * 1024}
      onAdd={(image) => setPhotos((list) => [...list, { id: `n${list.length + 1}-${image.name}`, uri: image.uri, state: 'uploading' }])}
      onRemove={(photo) => setPhotos((list) => list.filter((item) => item.id !== photo.id))}
      onRetry={(photo) => setPhotos((list) => list.map((item) => (item.id === photo.id ? { ...item, state: 'uploading' } : item)))}
    />
  );
}

function DraftStory() {
  const { draft, setDraft, clear, ready, restored } = useDraft('gallery:opskit', { text: '' });
  const [echo, setEcho] = useState('');
  const search = useDebouncedCallback((text: string) => setEcho(text), 300);
  return (
    <Gap>
      <Button
        size="sm"
        variant="tinted"
        label="Add a word to the draft"
        onPress={() => setDraft((previous) => ({ text: `${previous.text}word ` }))}
      />
      <Button size="sm" variant="secondary" label="Clear the draft" onPress={() => void clear()} />
      <Text role="subhead">{ready ? (restored ? 'Draft restored' : 'No draft saved yet') : 'Reading the draft...'}</Text>
      <Text role="callout" tone="muted">{draft.text === '' ? '(empty)' : draft.text}</Text>
      <Button size="sm" variant="secondary" label="Debounced echo (300 ms)" onPress={() => search(`pressed at ${toLegacyDateTime(Date.now())}`)} />
      <Note>{echo === '' ? 'Press the echo button.' : echo}</Note>
    </Gap>
  );
}

/** The story's own keys: nothing in the app reads them. */
const storyKeys = keys('opskit');
/** How often the story reads again while it is on screen. Short, so the gallery shows the timer working. */
const STORY_FEED_INTERVAL_MS = 5_000;

function LiveBoard() {
  // A local "server": a counter and the time of the read. No network is used.
  const reads = useRef(0);
  const fetcher = useCallback<ApiFetcher<{ reads: number; at: string }, object>>(async () => {
    reads.current += 1;
    return { data: { reads: reads.current, at: toLegacyDateTime(Date.now()) }, meta: {} };
  }, []);
  const board = useLiveQuery(storyKeys.custom('story', 'live'), fetcher, { feedInterval: STORY_FEED_INTERVAL_MS, staleTime: 0 });
  return (
    <Gap>
      <Text role="callout" tabular>
        {board.data ? `Read ${board.data.data.reads} ${board.data.data.reads === 1 ? 'time' : 'times'}, last at ${board.data.data.at}` : 'Reading...'}
      </Text>
      <Button size="sm" variant="secondary" label="Read now" onPress={() => void board.refetch()} />
      <Note>Reads when the screen opens, when it comes back into focus, and every 5 seconds while it is in focus (feedInterval).</Note>
    </Gap>
  );
}

function LiveQueryStory() {
  // Its own cache, so the story never touches the app's data; dropped when the story closes.
  const [client] = useState(createQueryClient);
  useEffect(() => () => client.clear(), [client]);
  return (
    <QueryClientProvider client={client}>
      <LiveBoard />
    </QueryClientProvider>
  );
}

function PeriodHelpersStory() {
  const period = currentPeriodMonth();
  const { start, end } = periodBounds(period);
  return (
    <Gap>
      <Text role="callout">{`Running period: ${period} (${start} to ${end})`}</Text>
      <Text role="callout">{`Day ${dayOfPeriod()} of ${daysInPeriod(period)}`}</Text>
      <Text role="callout">{`Gateway text "2026-11-22 23:59:59" reads as ${legacyDayTime('2026-11-22 23:59:59')}`}</Text>
    </Gap>
  );
}

export const stories: Story[] = [
  { id: 'opskit-signature-pad', title: 'SignaturePad', render: () => <SignaturePadStory /> },
  { id: 'opskit-steppers', title: 'PeriodStepper and MonthStepper', render: () => <PeriodStepperStory /> },
  { id: 'opskit-charts', title: 'BarChart and LineChart', render: () => <ChartsStory /> },
  { id: 'opskit-stat-grid', title: 'StatGrid', render: () => <StatGridStory /> },
  { id: 'opskit-export-button', title: 'ExportButton', render: () => <ExportStory /> },
  { id: 'opskit-photo-strip', title: 'PhotoStrip', render: () => <PhotoStripStory /> },
  { id: 'opskit-live-query', title: 'useLiveQuery', render: () => <LiveQueryStory /> },
  { id: 'opskit-drafts', title: 'useDraft and useDebouncedCallback', render: () => <DraftStory /> },
  { id: 'opskit-period-helpers', title: 'Period and legacy date helpers', render: () => <PeriodHelpersStory /> },
];
