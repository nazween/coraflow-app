/**
 * One sheet for an HOD or for HR (ATT-08, ATT-09, ATT-10). The page is the read-only sheet. Sign, send back and
 * return show only when the server's can{} says so, and each one asks, then posts, and only while online.
 */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError, newIdempotencyKey } from '@/lib/api';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import {
  ACTION_BAR_BOTTOM,
  Banner,
  Button,
  EmptyState,
  ErrorState,
  FloatingActionBar,
  ForbiddenState,
  NavBar,
  OfflineBanner,
  Screen,
  SkeletonRow,
  Text,
  confirm,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type BarAction,
  type ErrorLike,
  type SheetProps,
} from '@/ui';

import { afterWriteKeys, sheetKey } from '../../keys';
import { ContentScroll } from '../../sheets/components/ContentScroll';
import { SheetView } from '../../sheets/components/SheetView';
import { HUB_ROUTE, isForbiddenError, isNotFoundError, useGoBack, useSheetQuery } from '../../sheets/hooks';
import type { Sheet } from '../../schemas';
import {
  ALREADY_HANDLED,
  NO_ACCESS,
  RETURNED_MESSAGE,
  SENT_BACK_MESSAGE,
  SIGNED_MESSAGE,
  isAlreadyHandled,
  returnSheet,
  sendBackSheet,
  signSheet,
  type SignBody,
} from '../api';
import { NoteSheet } from '../components/NoteSheet';
import { SignSheet } from '../components/SignSheet';

const OFFLINE: ErrorLike = { code: 'network' };
const ACTION_BAR_HEIGHT = 70;
const HR_ROUTE = `${HUB_ROUTE}/hr`;

type OpenerRef = NonNullable<SheetProps['opener']>;
type Decision = 'sign' | 'send_back' | 'return';
type NoteDecision = 'send_back' | 'return';
type Payload = SignBody | { note: string };

interface Placed {
  primary: Decision | null;
  secondary: Decision | null;
  extra: Decision | null;
}

const WORDS: Record<Decision, { label: string; icon: 'pencil' | 'undo'; loading: string }> = {
  sign: { label: 'Sign', icon: 'pencil', loading: 'Signing' },
  send_back: { label: 'Send back', icon: 'undo', loading: 'Sending back' },
  return: { label: 'Return for correction', icon: 'undo', loading: 'Returning' },
};

/**
 * Sign sits with send back when both are allowed (sign primary, send back secondary). Anything left is the extra
 * action, because the bar holds two. Otherwise the actions run in that same order: sign, send back, return.
 */
function placeActions(can: { sign: boolean; send_back: boolean; return: boolean }): Placed {
  if (can.sign && can.send_back) {
    return { primary: 'sign', secondary: 'send_back', extra: can.return ? 'return' : null };
  }
  const order: Decision[] = [];
  if (can.sign) order.push('sign');
  if (can.send_back) order.push('send_back');
  if (can.return) order.push('return');
  return { primary: order[0] ?? null, secondary: order[1] ?? null, extra: order[2] ?? null };
}

function confirmCopy(decision: Decision, body: Payload): { title: string; message: string; confirmLabel: string } {
  if (decision === 'sign') {
    const last = 'use_last' in body && body.use_last === true;
    return {
      title: 'Sign this sheet?',
      message: last ? 'Your last signature is used, and the sheet goes to HR.' : 'Signing sends the sheet to HR.',
      confirmLabel: 'Sign',
    };
  }
  if (decision === 'send_back') {
    return {
      title: 'Send this sheet back?',
      message: 'The staff member gets your note and the sheet becomes a draft.',
      confirmLabel: 'Send back',
    };
  }
  return {
    title: 'Return this sheet?',
    message: 'It goes back as a draft. The HOD signature is removed, so an HOD has to sign it again.',
    confirmLabel: 'Return for correction',
  };
}

function fingerprintOf(decision: Decision, body: Payload): string {
  return `${decision}:${JSON.stringify(body)}`;
}

function post(id: number, decision: Decision, body: Payload, idempotencyKey: string) {
  if (decision === 'sign') return signSheet(id, body as SignBody, idempotencyKey);
  if (!('note' in body)) return Promise.resolve(null);
  return decision === 'send_back'
    ? sendBackSheet(id, body.note, idempotencyKey)
    : returnSheet(id, body.note, idempotencyKey);
}

export interface ReviewScreenProps {
  /** The sheet id from the route, or null when the route's parameter is not a number. */
  id: number | null;
}

/** The HOD's and HR's working screen for one sheet. */
export function ReviewScreen({ id }: ReviewScreenProps) {
  const client = useQueryClient();
  const { space } = useTheme();
  const goHub = useGoBack(HUB_ROUTE);
  const goHr = useGoBack(HR_ROUTE);
  const online = useIsOnline();
  const query = useSheetQuery(id);
  const [mode, setMode] = useState<Decision | null>(null);
  const [busy, setBusy] = useState<Decision | null>(null);
  // The bar builds onPress during render, so that callback cannot read a ref. This is the same in-flight guard.
  const [locked, setLocked] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [signed, setSigned] = useState(false);
  const [held, setHeld] = useState<Sheet | null>(null);
  const [leaving, setLeaving] = useState<NoteDecision | null>(null);
  const lock = useRef(false);
  const keys = useRef(new Map<string, string>());
  const barRef = useRef<View>(null);
  const extraRef = useRef<View>(null);
  const seenId = useRef<number | null | undefined>(undefined);

  useEffect(() => {
    if (seenId.current === undefined) {
      seenId.current = id;
      return;
    }
    if (seenId.current === id) return;
    seenId.current = id;
    setMode(null);
    setBusy(null);
    setFieldError(null);
    setSigned(false);
    setHeld(null);
    setLeaving(null);
  }, [id]);

  const displayed = query.data ?? held ?? undefined;
  const nav = <NavBar testID="attendance-review-nav" title="Review" leading={{ icon: 'chev-l', label: 'Back', onPress: goHub }} />;
  const frame = (content: React.ReactNode) => (
    <Screen testID="attendance-review-screen" navBar={nav}>
      <View style={{ paddingHorizontal: space.gutter }}>{content}</View>
    </Screen>
  );

  if (id === null) {
    return frame(
      <EmptyState testID="attendance-review-missing" icon="calcheck" tone="fill" title="We couldn't find that sheet" message="It may have been removed." />,
    );
  }

  // Send back and return leave this screen at once; the toast says it worked. Until the screen is gone it shows the sheet
  // without any action, even if a refetch is refused.
  if (leaving) {
    return (
      <Screen testID="attendance-review-screen" scroll="list" navBar={nav}>
        <ContentScroll testID="attendance-review-left" gap={space.lg} bottomPadding={space.xxl}>
          {displayed ? <SheetView sheet={displayed} /> : null}
        </ContentScroll>
      </Screen>
    );
  }

  if (query.isError && isForbiddenError(query.error) && held === null && !signed) {
    return frame(<ForbiddenState testID="attendance-review-forbidden" />);
  }
  if (query.isError && isNotFoundError(query.error) && held === null) {
    return frame(
      <EmptyState testID="attendance-review-missing" icon="calcheck" tone="fill" title="We couldn't find that sheet" message="It may have been removed." />,
    );
  }
  if (displayed === undefined) {
    if (query.isError) {
      return frame(
        <ErrorState
          testID="attendance-review-error"
          title="Couldn't load the sheet"
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />,
      );
    }
    if (!online || query.fetchStatus === 'paused') {
      return frame(
        <ErrorState testID="attendance-review-offline" title="Couldn't load the sheet" error={OFFLINE} onRetry={() => void query.refetch()} retrying={false} />,
      );
    }
    return frame(<SkeletonRow testID="attendance-review-skeleton" count={4} leading="circle" card />);
  }

  const sheet = displayed;
  const placed = placeActions(sheet.can);
  const showBar = placed.primary !== null;

  const openerFor = (decision: Decision): OpenerRef => (placed.extra === decision ? extraRef : barRef);

  // Already handled or refused: the open sheet closes, so what the person sees next is the sheet as the server now
  // has it (or the forbidden state), not a Sign or Send back button for a decision that can no longer be made.
  const settle = (message: string) => {
    toast({ message, tone: 'danger' });
    setMode(null);
    setFieldError(null);
    void invalidateForNotice(client, afterWriteKeys(id));
  };

  const fail = (error: unknown) => {
    void haptic('error');
    if (isAlreadyHandled(error)) {
      settle(ALREADY_HANDLED);
      return;
    }
    if (isApiError(error) && error.status === 403) {
      settle(NO_ACCESS);
      return;
    }
    const note = isApiError(error) ? error.fields.note?.[0] : undefined;
    const signature = isApiError(error) ? error.fields.signature?.[0] : undefined;
    if (note || signature) {
      setFieldError(note ?? signature ?? null);
      return;
    }
    toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    if (isApiError(error) && error.status === 409) void invalidateForNotice(client, afterWriteKeys(id));
  };

  const run = async (decision: Decision, body: Payload, asker?: OpenerRef) => {
    if (lock.current) return;
    lock.current = true;
    setLocked(true);
    setFieldError(null);
    try {
      if (!requireOnline(() => undefined, { toast })) return;
      const copy = confirmCopy(decision, body);
      // Focus goes back to the button that asked (inside the open sheet), not to the bar behind it.
      if (!(await confirm({ ...copy, opener: asker ?? openerFor(decision) }))) return;
      if (!requireOnline(() => undefined, { toast })) return;

      const mark = fingerprintOf(decision, body);
      let key = keys.current.get(mark);
      if (!key) {
        key = newIdempotencyKey();
        keys.current.set(mark, key);
      }
      setBusy(decision);
      const answer = await post(id, decision, body, key);
      if (!answer) return;
      keys.current.delete(mark);

      if (decision === 'sign') {
        const next = answer.sheet ?? sheet;
        if (answer.sheet) client.setQueryData(sheetKey(id), { data: answer.sheet, meta: {} });
        setHeld(next);
        setSigned(true);
        setMode(null);
        void haptic('success');
        void invalidateForNotice(client, afterWriteKeys(id));
        return;
      }

      setLeaving(decision);
      setMode(null);
      void haptic('warning');
      void invalidateForNotice(client, afterWriteKeys(id));
      // This screen leaves at once, so the toast (drawn by the app-wide host) is what says it worked, on the list too.
      toast({ message: decision === 'send_back' ? SENT_BACK_MESSAGE : RETURNED_MESSAGE, tone: 'success' });
      if (decision === 'send_back') goHub();
      else goHr();
    } catch (error) {
      const retryable = isApiError(error) && error.isRetryable();
      if (!retryable) keys.current.delete(fingerprintOf(decision, body));
      fail(error);
    } finally {
      lock.current = false;
      setLocked(false);
      setBusy(null);
    }
  };

  const open = (decision: Decision) => {
    if (locked || busy !== null) return;
    setFieldError(null);
    setMode(decision);
  };

  const action = (decision: Decision): BarAction => ({
    label: WORDS[decision].label,
    icon: WORDS[decision].icon,
    loading: busy === decision,
    loadingLabel: WORDS[decision].loading,
    disabled: busy !== null,
    onPress: () => open(decision),
  });

  return (
    <Screen
      testID="attendance-review-screen"
      scroll="list"
      navBar={nav}
      bottomInset={showBar ? ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT + space.lg : 0}
    >
      <ContentScroll
        testID="attendance-review-scroll"
        gap={space.lg}
        bottomPadding={space.xxl}
        onRefresh={() => void query.refetch()}
        refreshing={query.isRefetching}
      >
        {!online ? <OfflineBanner testID="attendance-review-offline-banner" status="offline" /> : null}
        {signed ? <Banner testID="attendance-review-signed" tone="ok" title={SIGNED_MESSAGE} /> : null}
        <SheetView sheet={sheet} />
        {placed.primary === null && !signed ? (
          <Text role="subhead" tone="muted" testID="attendance-review-readonly">
            You can read this sheet. There is nothing for you to sign or return.
          </Text>
        ) : null}
        {placed.extra ? (
          <Button
            ref={extraRef}
            testID="attendance-review-extra"
            label={WORDS[placed.extra].label}
            icon={WORDS[placed.extra].icon}
            variant="secondary"
            block
            disabled={busy !== null}
            loading={busy === placed.extra}
            loadingLabel={WORDS[placed.extra].loading}
            onPress={() => open(placed.extra as Decision)}
          />
        ) : null}
      </ContentScroll>

      {placed.primary ? (
        <View ref={barRef} collapsable={false} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <FloatingActionBar
            testID="attendance-review-bar"
            primary={action(placed.primary)}
            secondary={placed.secondary ? action(placed.secondary) : undefined}
          />
        </View>
      ) : null}

      <SignSheet
        visible={mode === 'sign'}
        hasLast={sheet.has_last_hod_signature}
        busy={busy === 'sign'}
        error={fieldError}
        opener={barRef}
        onClose={() => {
          if (busy === 'sign') return;
          setMode(null);
          setFieldError(null);
        }}
        onSign={(body, asker) => void run('sign', body, asker)}
      />
      <NoteSheet
        visible={mode === 'send_back' || mode === 'return'}
        kind={mode === 'return' ? 'return' : 'send_back'}
        busy={busy === 'send_back' || busy === 'return'}
        error={fieldError}
        opener={openerFor(mode === 'return' ? 'return' : 'send_back')}
        onClose={() => {
          if (busy === 'send_back' || busy === 'return') return;
          setMode(null);
          setFieldError(null);
        }}
        onSubmit={(note, asker) => {
          if (mode !== 'send_back' && mode !== 'return') return;
          void run(mode, { note }, asker);
        }}
      />
    </Screen>
  );
}
