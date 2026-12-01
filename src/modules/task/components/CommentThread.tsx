import React from 'react';
import { View } from 'react-native';

import type { Person } from '@/features/workflow';
import { Avatar, Card, PressableScale, Spinner, Text, useTheme } from '@/ui';

import { commentStamp, commentTime } from '../format';
import type { PendingItem } from '../hooks';
import type { TaskComment } from '../types';

export const NOT_SENT_TEXT = 'Not sent. Tap to try again.';
export const SENDING_TEXT = 'Sending…';

export interface CommentThreadProps {
  /** The thread the server holds, oldest first. */
  comments: readonly TaskComment[];
  /** Comments still on the phone (waiting, being sent, or refused), oldest first: they follow the server's. */
  pending: readonly PendingItem[];
  /** The signed-in person, as the author of what is still on the phone. */
  me: Person | null;
  /** A long press on one of my own comments: the screen asks before it deletes. */
  onDelete: (comment: TaskComment) => void;
  /** A refused comment was pressed: send it again. */
  onRetry: (item: PendingItem) => void;
  /** A long press on a refused comment: the screen asks before it throws it away. */
  onDiscard: (item: PendingItem) => void;
}

function bodyOfEntry(item: PendingItem): string {
  const body = (item.entry.body as { body?: unknown } | null)?.body;
  return typeof body === 'string' ? body : '';
}

/**
 * The thread of a task: every comment oldest first with its author, time and words, then the ones still on the phone. A comment
 * that is on its way says "Sending…"; one the server refused keeps its words and says "Not sent. Tap to try again.". A long press
 * on one of my own comments offers to delete it (a screen reader has the same as an action).
 */
export function CommentThread({ comments, pending, me, onDelete, onRetry, onDiscard }: CommentThreadProps) {
  const { color, space } = useTheme();

  if (comments.length === 0 && pending.length === 0) {
    return (
      <View testID="task-comments-empty" style={{ paddingHorizontal: space.lg, paddingVertical: space.lg }}>
        <Text role="callout" tone="muted" style={{ textAlign: 'center' }}>
          No comments yet.
        </Text>
      </View>
    );
  }

  return (
    <Card testID="task-comments" separatorInset={72}>
      {comments.map((comment) => {
        const name = comment.author.name || comment.author.staff_id;
        const stamp = commentTime(comment.created_at);
        const content = (
          <View style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg }}>
            <Avatar name={comment.author.name} uri={comment.author.avatar_url} size={44} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.sm }}>
                <Text role="callout">{comment.mine ? 'You' : name}</Text>
                <Text role="caption" tone="muted" accessibilityLabel={commentStamp(comment.created_at)}>
                  {stamp}
                </Text>
              </View>
              <Text role="body" selectable={!comment.mine}>
                {comment.body}
              </Text>
            </View>
          </View>
        );
        if (!comment.mine) {
          return (
            <View key={comment.id} testID={`task-comment-${comment.id}`}>
                <View accessible accessibilityRole="text" accessibilityLabel={`${name}, ${stamp}: ${comment.body}`}>
                {content}
              </View>
            </View>
          );
        }
        return (
          <View key={comment.id} testID={`task-comment-${comment.id}`}>
            <PressableScale
              testID={`task-comment-${comment.id}-press`}
              scaleTo={1}
              pressedOpacity={1}
              accessibilityRole="button"
              accessibilityLabel={`You, ${stamp}: ${comment.body}`}
              accessibilityHint="Hold to delete this comment"
              accessibilityActions={[{ name: 'delete', label: 'Delete comment' }]}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'delete') onDelete(comment);
              }}
              onLongPress={() => onDelete(comment)}
              delayLongPress={350}
              style={({ pressed }) => (pressed ? { backgroundColor: color.pressed } : null)}
            >
              {content}
            </PressableScale>
          </View>
        );
      })}
      {pending.map((item) => {
        const words = bodyOfEntry(item);
        const stamp = commentTime(item.entry.createdAt);
        const inner = (
          <View style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg }}>
            <Avatar name={me?.name ?? ''} uri={me?.avatar_url} size={44} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.sm }}>
                <Text role="callout">You</Text>
                <Text role="caption" tone="muted">
                  {stamp}
                </Text>
              </View>
              <Text role="body">{words}</Text>
              {item.failed ? (
                <Text role="caption" tone="danger" testID={`task-pending-comment-${item.entry.id}-note`}>
                  {NOT_SENT_TEXT}
                </Text>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <Spinner size={14} color={color.muted} />
                  <Text role="caption" tone="muted" testID={`task-pending-comment-${item.entry.id}-note`}>
                    {SENDING_TEXT}
                  </Text>
                </View>
              )}
            </View>
          </View>
        );
        return (
          <View key={item.entry.id}>
            {item.failed ? (
              <PressableScale
                testID={`task-pending-comment-${item.entry.id}`}
                scaleTo={1}
                pressedOpacity={1}
                accessibilityRole="button"
                accessibilityLabel={`You, ${stamp}: ${words}. ${NOT_SENT_TEXT}`}
                accessibilityHint="Sends the comment again. Hold to throw it away."
                accessibilityActions={[{ name: 'discard', label: 'Throw the comment away' }]}
                onAccessibilityAction={(event) => {
                  if (event.nativeEvent.actionName === 'discard') onDiscard(item);
                }}
                onPress={() => onRetry(item)}
                onLongPress={() => onDiscard(item)}
                delayLongPress={350}
                style={({ pressed }) => (pressed ? { backgroundColor: color.pressed } : null)}
              >
                {inner}
              </PressableScale>
            ) : (
              <View
                testID={`task-pending-comment-${item.entry.id}`}
                accessible
                accessibilityRole="text"
                accessibilityLabel={`You, ${stamp}: ${words}. Sending`}
                accessibilityState={{ busy: true }}
              >
                {inner}
              </View>
            )}
          </View>
        );
      })}
    </Card>
  );
}
