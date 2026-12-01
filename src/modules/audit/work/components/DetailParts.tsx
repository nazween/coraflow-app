/**
 * The parts the three detail screens share (task C-APP-AUD-03): the frame with a bar and a footer that rides on the keyboard, the comment
 * box and the comments, the photos, the history, and what a detail shows while it loads, when it is gone, when the person may not open
 * it and when the read failed.
 */
import React, { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PhotoStrip, type StripPhoto } from '@/features/opskit';
import type { Fact } from '@/features/workflow';
import { usePortalPhotos } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Pill,
  Row,
  Screen,
  Skeleton,
  SkeletonRow,
  TextArea,
  Text,
  photoName,
  useTheme,
  type ErrorLike,
  type IconName,
} from '@/ui';

import { AUDIT_MODULE } from '../../api';
import { auditDateTime, type LegacyZone } from '../../dates';
import { isForbiddenError } from '../../core/hooks';
import type { HistoryLine, PillSpec } from '../format';
import { COMMENT_MAX } from '../schemas';

/**
 * One row of the facts card (the workflow kit's `FactsCard`), made through a function so that an icon stays an icon name of the kit
 * wherever the row is written, also inside a conditional list.
 */
export function fact(label: string, value: string, icon: IconName): Fact {
  return { label, value, icon };
}

// ---------------------------------------------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------------------------------------------

export interface DetailFrameProps {
  title: string;
  onBack: () => void;
  /** At the right of the bar: the screen's own buttons. */
  trailing?: ReactNode;
  /** Pinned under the scroll and lifted above the keyboard: the comment box. */
  footer?: ReactNode;
  onRefresh?: () => void | Promise<unknown>;
  refreshing?: boolean;
  testID: string;
  children: ReactNode;
}

/**
 * The frame of a detail: the kit's Screen and NavBar over a scroll of Groups, and a footer (the comment box) that rides on top of the
 * keyboard. It follows the keyboard behaviour of the Tasks detail: the keyboard view sits under the bar and holds both the scroll and
 * the footer, and the footer keeps the bottom safe area only while the keyboard is down. Without a footer the Screen keeps its own
 * safe areas.
 *
 * Offline, the app's one banner is the first thing on the page (with the count of changes waiting), as it is on the lists: what is
 * saved stays on screen under it.
 */
export function DetailFrame({ title, onBack, trailing, footer, onRefresh, refreshing, testID, children }: DetailFrameProps) {
  const { color, space } = useTheme();
  const insets = useSafeAreaInsets();
  const online = useIsOnline();
  const { pending } = useOutbox(AUDIT_MODULE);
  const [keyboardUp, setKeyboardUp] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return (
    <KeyboardAvoidingView testID={`${testID}-keyboard`} style={{ flex: 1 }} behavior="padding">
      <Screen
        testID={testID}
        navBar={<NavBar testID={`${testID}-nav`} title={title} leading={{ icon: 'chev-l', label: 'Back', onPress: onBack }} trailing={trailing} />}
        edges={footer ? ['top', 'left', 'right'] : undefined}
        onRefresh={onRefresh}
        refreshing={refreshing}
      >
        {online ? null : (
          // The room a Group takes, so the banner lines up with the cards under it.
          <View style={{ marginHorizontal: space.gutter, marginBottom: space.xxl }}>
            <OfflineBanner testID="audit-offline" status="offline" pendingCount={pending} />
          </View>
        )}
        {children}
      </Screen>
      {footer ? (
        <View testID={`${testID}-footer`} style={{ backgroundColor: color.bg, paddingBottom: keyboardUp ? 0 : insets.bottom }}>
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------------------------------------

export interface ComposerProps {
  /** Sends the words. Answers false when nothing was saved: the words then come back into the box. */
  onSend: (body: string) => Promise<boolean>;
  /** A send is on its way: Send is off and the box stays as it is. */
  busy: boolean;
  testID?: string;
}

/**
 * The comment box: a text area that grows with its words and a Send button, in one bar the screen pins above the keyboard. Send is off
 * while the box holds only spaces or a send is on its way. The box empties at once; if the server refused the comment the words come back.
 */
export function Composer({ onSend, busy, testID = 'audit-composer' }: ComposerProps) {
  const { color, space } = useTheme();
  const [text, setText] = useState('');
  const body = text.trim();

  const send = async () => {
    if (body === '' || busy) return;
    const sent = text;
    setText('');
    const saved = await onSend(body);
    if (!saved) setText((current) => (current === '' ? sent : current));
  };

  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: space.sm,
        paddingHorizontal: space.gutter,
        paddingVertical: space.sm,
        backgroundColor: color.bg,
        borderTopWidth: 1,
        borderTopColor: color.sep,
      }}
    >
      <TextArea
        testID={`${testID}-input`}
        value={text}
        onChange={setText}
        accessibilityLabel="Write a comment"
        placeholder="Write a comment"
        minHeight={44}
        maxHeight={120}
        maxLength={COMMENT_MAX}
        style={{ flex: 1 }}
      />
      <Button testID={`${testID}-send`} label="Send" accessibilityLabel="Send comment" loading={busy} loadingLabel="Sending" disabled={body === '' || busy} onPress={() => void send()} />
    </View>
  );
}

export interface CommentsCardProps {
  comments: readonly { id: number; user_name: string | null; comment: string; created_at: string | null }[];
  zone?: LegacyZone;
  /** "No comments yet" is the website's own empty line. */
  emptyMessage?: string;
  testID?: string;
}

/** The comments, oldest first, as the website shows them: who, when, and what they wrote. */
export function CommentsCard({ comments, zone, emptyMessage = 'No comments yet', testID = 'audit-comments' }: CommentsCardProps) {
  const { space } = useTheme();
  if (comments.length === 0) {
    return (
      <Group testID={testID}>
        <Card padded>
          <Text testID={`${testID}-empty`} tone="muted">
            {emptyMessage}
          </Text>
        </Card>
      </Group>
    );
  }
  return (
    <Group testID={testID}>
      <Card>
        {comments.map((comment) => {
          const who = comment.user_name ?? 'Someone';
          const when = auditDateTime(comment.created_at, zone);
          return (
            <View
              key={comment.id}
              testID={`${testID}-${comment.id}`}
              accessible
              accessibilityRole="text"
              accessibilityLabel={[who, when, comment.comment].filter((part) => part !== '').join(', ')}
              style={{ flexDirection: 'row', gap: space.md, paddingVertical: 13, paddingStart: space.md, paddingEnd: space.lg }}
            >
              <Avatar name={who} size={44} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6 }}>
                  <Text role="subhead">{who}</Text>
                  {when !== '' ? (
                    <Text role="caption" tone="muted" tabular>
                      {when}
                    </Text>
                  ) : null}
                </View>
                <Text role="body">{comment.comment}</Text>
              </View>
            </View>
          );
        })}
      </Card>
    </Group>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Pills, photos, history
// ---------------------------------------------------------------------------------------------------------

/** A wrapping row of pills, each an icon and a word. */
export function PillRow({ pills, testID }: { pills: readonly PillSpec[]; testID?: string }) {
  const { space } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {pills.map((pill) => (
        <Pill
          key={pill.label}
          tone={pill.tone}
          icon={pill.icon}
          label={pill.label}
          testID={testID ? `${testID}-${pill.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : undefined}
        />
      ))}
    </View>
  );
}

export interface WorkPhotosProps {
  photos: readonly { id: number; file_path: string; caption: string | null; source: string | null }[];
  testID?: string;
}

/**
 * The photos of an action or an issue as a read-only strip (the operations kit's PhotoStrip). A tap on a photo opens it full screen
 * in the shared viewer (the strip does that). A photo the action inherited from its source question says so for a screen reader:
 * "Photo 2 of 3 from the inspection, kitchen tap", and the strip adds "opens full screen".
 */
export function WorkPhotos({ photos, testID = 'audit-photos' }: WorkPhotosProps) {
  // `file_path` is a path on the portal or an address on another host; the portal serves files to signed-in people only.
  const strip: StripPhoto[] = usePortalPhotos(
    photos.map((photo, index): StripPhoto => ({
      id: String(photo.id),
      uri: photo.file_path,
      label: `${photoName(index, photos.length)}${photo.source === 'inspection' ? ' from the inspection' : ''}${photo.caption ? `, ${photo.caption}` : ''}`,
    })),
  );
  return <PhotoStrip photos={strip} readOnly testID={testID} />;
}

/** The history of a record, newest first: what was done, who did it and when. */
export function HistoryCard({ lines, testID = 'audit-history' }: { lines: readonly HistoryLine[]; testID?: string }) {
  return (
    <Card testID={testID}>
      {lines.map((line) => (
        <Row key={line.id} testID={`${testID}-${line.id}`} title={line.text} subtitle={[line.who, line.when].filter((part) => part !== '').join(' · ')} />
      ))}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------------------------------------

/** What a detail shows before its answer arrives: the same blocks as the detail, in grey. Reads as one "Loading". */
export function DetailSkeleton({ testID = 'audit-detail-skeleton' }: { testID?: string }) {
  const { space } = useTheme();
  return (
    <View testID={testID} accessible accessibilityLabel="Loading" style={{ gap: space.md }}>
      <Group>
        <Card padded>
          <View style={{ flexDirection: 'row', gap: space.xs }}>
            <Skeleton width={104} height={26} radius={13} />
            <Skeleton width={92} height={26} radius={13} />
          </View>
          <Skeleton width="92%" height={22} style={{ marginTop: space.md }} />
          <Skeleton width="60%" height={22} style={{ marginTop: space.xs }} />
          <Skeleton width="100%" height={14} style={{ marginTop: space.md }} />
          <Skeleton width="70%" height={14} style={{ marginTop: space.xs }} />
        </Card>
      </Group>
      <SkeletonRow count={3} card />
    </View>
  );
}

/** The server said 404: on these reads a bare "Not found" means the record is gone. */
export function isMissing(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return (error as { status?: unknown }).status === 404;
}

/** What an error card is told when the phone is offline and nothing is saved: it says "Check your connection and try again." */
export const OFFLINE_ERROR: ErrorLike = { code: 'network' };

export interface DetailStateProps {
  /** Nothing has arrived yet. */
  pending: boolean;
  /** The read is waiting for a connection: nothing is saved and the phone is offline. */
  paused: boolean;
  error: unknown;
  online: boolean;
  onRetry: () => void;
  retrying: boolean;
  /** Back to the list, for a record that is gone. */
  onBack: () => void;
  /** "Couldn't load this action". */
  errorTitle: string;
  /** "this action": what is gone. */
  missingLabel: string;
  testID: string;
}

/**
 * What a detail shows while it loads, when it may not be opened, when it is gone and when the read failed. A 403 is final: the kit's
 * state says "You don't have access" and offers no retry (the app's shell reads `/me` again by itself on a 403). A 404 says the record
 * is gone and offers the way back. Anything else is the error card with "Try again". Offline with nothing saved the read waits for the
 * connection instead of failing, and a skeleton that never ends would say nothing: the card then says to check the connection (once the
 * connection is back the read goes on and the skeleton returns while it runs).
 */
export function DetailState({ pending, paused, error, online, onRetry, retrying, onBack, errorTitle, missingLabel, testID }: DetailStateProps) {
  if (pending && (online || !paused)) return <DetailSkeleton testID={`${testID}-loading`} />;
  if (!pending && isForbiddenError(error)) {
    return (
      <Group>
        <ForbiddenState testID={`${testID}-forbidden`} />
      </Group>
    );
  }
  if (!pending && isMissing(error)) {
    return (
      <Group>
        <EmptyState
          testID={`${testID}-missing`}
          icon="search"
          tone="fill"
          title={`We couldn't find ${missingLabel}`}
          message="It may have been deleted, or the link is wrong."
          action={{ label: 'Go back', onPress: onBack }}
        />
      </Group>
    );
  }
  return (
    <Group>
      <ErrorState testID={`${testID}-error`} title={errorTitle} error={(online ? error : OFFLINE_ERROR) as ErrorLike} onRetry={onRetry} retrying={retrying} />
    </Group>
  );
}
