import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { useSubmit } from '@/features/workflow';
import { isApiError, newIdempotencyKey } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { getNetMonitor, useIsOnline } from '@/lib/net';
import {
  Banner,
  Button,
  Card,
  ChipGroup,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Section,
  SkeletonRow,
  Text,
  confirm,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { StateFrame } from '../../components/StateFrame';
import { EVENT_HOME, eventRoute, isForbiddenError, isNotFoundError, useEvent, useGoBack } from '../../hooks';
import type { EventItem } from '../../types';
import { broadcastEvent } from '../api';
import {
  CHANNEL_OPTIONS,
  OFFLINE_SEND_MESSAGE,
  RECENTLY_SENT_MESSAGE,
  broadcastSentence,
  channelLabel,
  resultLines,
} from '../format';
import { usePendingCount } from '../hooks';
import { useBindManageClient } from '../outbox';
import type { BroadcastResult, NotifyChannel } from '../types';

/** Failures the app handles by itself somewhere else: a ended session, a forced step, a call that was cancelled. */
function handledElsewhere(error: { status: number; code: string }): boolean {
  return error.status === 401 || error.code === 'first_login' || error.code === 'new_pin' || error.code === 'aborted';
}

/**
 * True for an answer the server keeps under its Idempotency-Key and replays for every later request with that key: 400, 403 (not
 * "sign in again"), 404, 409 conflict or stale (`recently_sent` included) and 422. Such a key is spent: a new try needs a new key,
 * or the server answers the old refusal again for ever, also after its one-minute lock has gone. A try with no answer, a timeout,
 * 429, a 5xx and 409 idempotency_in_progress keep the key, so the server can still answer with the first result.
 */
function isStoredRefusal(error: { status: number; code: string; reason: string | null }): boolean {
  switch (error.status) {
    case 400:
    case 404:
    case 422:
      return true;
    case 403:
      return error.reason !== 'recent_auth_required';
    case 409:
      return error.code === 'conflict' || error.code === 'stale';
    default:
      return false;
  }
}

export interface BroadcastScreenProps {
  /** The event id from the route, or null when the route's parameter is not a number. */
  id: number | null;
}

/**
 * `/m/event/[id]/broadcast` (EVT-13): tell the staff about an event again. The person picks how (in the app, WhatsApp, email, or
 * WhatsApp and email), reads in one sentence what will happen, and confirms. A broadcast reaches every active member of staff and
 * cannot be taken back, so it is treated as a deliberate act:
 *   - a confirm names the channel, and there is no Undo;
 *   - it is never queued for later: it is sent at once, and refused with "Connect to send this." when the phone is offline;
 *   - it is sent with an Idempotency-Key made for this screen, so a second try after a lost answer cannot tell everyone twice; a
 *     final refusal of the server (sent a moment ago, not allowed) spends the key, so a later try is a new request;
 *   - the button is off while it runs, and the counts the server answered are shown afterwards;
 *   - a second broadcast inside a minute is refused by the server, and the screen says "This was sent a moment ago."
 * Only a person who may broadcast this event gets it.
 */
export function BroadcastScreen({ id }: BroadcastScreenProps) {
  const allowed = useCan('event.create');
  const online = useIsOnline();
  const goBack = useGoBack(id !== null ? eventRoute(id) : EVENT_HOME);
  const query = useEvent(allowed ? id : null);

  const frame = (children: React.ReactNode) => (
    <StateFrame title="Tell staff" onBack={goBack} testID="event-broadcast-frame">
      {children}
    </StateFrame>
  );

  if (!allowed) return frame(<ForbiddenState testID="event-broadcast-forbidden" />);
  const missing = <EmptyState testID="event-broadcast-missing" icon="ticket" title="We couldn't find that event" message="It may have been removed." />;
  if (id === null) return frame(missing);
  if (query.isError && isForbiddenError(query.error)) return frame(<ForbiddenState testID="event-broadcast-forbidden" />);
  if (query.isError && isNotFoundError(query.error)) return frame(missing);

  const event = query.event;
  if (event === undefined) {
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <EmptyState
          testID="event-broadcast-offline"
          icon="cloud-off"
          tone="fill"
          title="No connection"
          message="You're offline. Connect to tell staff about this event."
        />,
      );
    }
    if (query.isError) {
      return frame(<ErrorState testID="event-broadcast-error" error={query.error as ErrorLike} onRetry={() => void query.refetch()} retrying={query.isRefetching} />);
    }
    return frame(<SkeletonRow testID="event-broadcast-skeleton" count={3} leading="none" lines={1} card />);
  }
  if (!event.can.broadcast || event.id < 0) return frame(<ForbiddenState testID="event-broadcast-forbidden" />);
  return <BroadcastForm event={event} />;
}

interface Done {
  channel: NotifyChannel;
  result: BroadcastResult;
}

function BroadcastForm({ event }: { event: EventItem }) {
  useBindManageClient();
  const { space } = useTheme();
  const goBack = useGoBack(eventRoute(event.id));
  const online = useIsOnline();
  const pending = usePendingCount();
  const [channel, setChannel] = useState<NotifyChannel>('app');
  const [done, setDone] = useState<Done | null>(null);
  /** What the person is told under the button when nothing was sent: offline, or sent a moment ago. */
  const [refusal, setRefusal] = useState<string | null>(null);
  // One key for each way of telling, made the first time it is used and kept while the outcome is unknown: a try that gets no
  // answer is repeated with the same key, and the server replies with the first result instead of sending again. A final refusal
  // spends the key (the server would replay it for ever), so the next press makes a new one.
  const keys = useRef<Partial<Record<NotifyChannel, string>>>({});

  const { submit, busy } = useSubmit(async (way: NotifyChannel) => {
    const key = (keys.current[way] ??= newIdempotencyKey());
    try {
      const result = await broadcastEvent(event.id, way, key);
      haptic('success');
      setDone({ channel: way, result });
    } catch (error) {
      if (isApiError(error) && !error.isRetryable() && isStoredRefusal(error) && keys.current[way] === key) delete keys.current[way];
      if (!isApiError(error) || handledElsewhere(error)) throw error;
      if (error.status === 409 && error.reason === 'recently_sent') {
        setRefusal(RECENTLY_SENT_MESSAGE);
        return;
      }
      // A refusal of the server is shown in its own words ("Only HR can do that."), not in the app's words for the code.
      haptic('error');
      toast({ message: error.message.trim() || errorSentence(error), tone: 'danger' });
    }
  });

  const send = async () => {
    if (busy) return;
    setRefusal(null);
    // Asked at the moment of the press, not at the last render, so a press right after the phone went offline is caught.
    if (!getNetMonitor().isOnline()) {
      toast({ message: OFFLINE_SEND_MESSAGE, tone: 'info' });
      setRefusal(OFFLINE_SEND_MESSAGE);
      return;
    }
    const yes = await confirm({
      title: `Tell staff by ${channelLabel(channel)}?`,
      message: `${broadcastSentence(channel)} This can't be undone.`,
      confirmLabel: 'Send now',
      cancelLabel: 'Not now',
    });
    if (!yes) return;
    // The connection can go while the question is open.
    if (!getNetMonitor().isOnline()) {
      toast({ message: OFFLINE_SEND_MESSAGE, tone: 'info' });
      setRefusal(OFFLINE_SEND_MESSAGE);
      return;
    }
    await submit(channel);
  };

  return (
    <Screen
      testID="event-broadcast"
      navBar={<NavBar testID="event-broadcast-nav" title="Tell staff" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      {!online ? (
        <Group style={{ marginBottom: space.md }}>
          <OfflineBanner testID="event-broadcast-offline-banner" status="offline" pendingCount={pending} />
        </Group>
      ) : null}

      <Group>
        <Text role="caption" tone="muted">
          Tell staff about
        </Text>
        <Text role="title" tone="lagoon" accessibilityRole="header" testID="event-broadcast-name">
          {event.name}
        </Text>
      </Group>

      {done ? (
        <Group>
          <Section title="Sent" variant="small">
            <Card testID="event-broadcast-result">
              {resultLines(done.channel, done.result).map((line) => (
                <Row key={line} testID="event-broadcast-result-line" icon="check-circle" iconTone="teal" title={line} chevron={false} accessibilityRole="text" />
              ))}
            </Card>
          </Section>
          <Button testID="event-broadcast-done" label="Done" variant="secondary" block onPress={goBack} />
        </Group>
      ) : (
        <Group>
          <Section title="How" variant="small">
            <ChipGroup
              testID="event-broadcast-channel"
              accessibilityLabel="How to tell staff"
              options={CHANNEL_OPTIONS}
              value={channel}
              onChange={(next) => {
                setChannel(next as NotifyChannel);
                setRefusal(null);
              }}
              disabled={busy}
            />
          </Section>
          <Card padded testID="event-broadcast-sentence-card" style={{ marginBottom: space.md }}>
            <Text role="body" testID="event-broadcast-sentence">
              {broadcastSentence(channel)}
            </Text>
          </Card>
          {refusal ? (
            <View style={{ marginBottom: space.md }}>
              <Banner testID="event-broadcast-refusal" tone="warn" title={refusal} />
            </View>
          ) : null}
          <Button
            testID="event-broadcast-send"
            label="Send"
            icon="bell"
            block
            loading={busy}
            disabled={busy}
            onPress={() => void send()}
            accessibilityHint="Asks you to confirm first"
          />
        </Group>
      )}
    </Screen>
  );
}
