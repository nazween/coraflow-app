import React from 'react';
import { StyleSheet, View } from 'react-native';

import { CollapsingItem } from '@/features/workflow';
import { relativeTime } from '@/lib/format';
import { Avatar, Button, Icon, PressableScale, Skeleton, Text, useTheme } from '@/ui';

import { NeedsConnection } from '../components/NeedsConnection';
import { plural } from '../format';
import { personMeta } from './format';
import type { WifiRequest } from './types';

export interface RequestCardProps {
  request: WifiRequest;
  /** What "now" is, for "08:12", "Yesterday". */
  now: number;
  /** Not the first card of the list: it has a hairline above it (the mockup's ".ap-li+.ap-li .wf-rq"). */
  separated: boolean;
  /** The approver decided it on this phone and the write is on its way: the card is folded away (Undo unfolds it). */
  leaving: boolean;
  /** No connection: both buttons are grey, and a press on one says "Needs a connection". */
  offline: boolean;
  onApprove: (request: WifiRequest) => void;
  onReject: (request: WifiRequest) => void;
}

/** ".wf-rq-act .btn": each button is at least 48 pt high (the buttons of the kit are 44 or 54). */
export const REQUEST_BUTTON_HEIGHT = 48;

/** What a screen reader says for the change: "From 1 to 2 devices". */
function changeLabel(request: WifiRequest): string {
  return `From ${request.currentLimit} to ${plural(request.requestedLimit, 'device')}`;
}

/**
 * One request for another device (WIFI-05, the mockup's ".wf-rq"): the person's picture, name, staff ID and department, the
 * time, the change ("1 → 2 devices"), the reason in quotes, and Reject and Approve at 48 pt. When the approver decides, the card
 * folds away (280 ms) and unfolds in place if Undo takes the decision back.
 *
 * Both buttons name the person ("Approve Ali Test, 1 to 2 devices"), so a screen reader hears which card they belong to.
 */
export function RequestCard({ request, now, separated, leaving, offline, onApprove, onReject }: RequestCardProps) {
  const { color, space } = useTheme();
  const { person } = request;
  const time = relativeTime(request.createdAt, now);

  return (
    <CollapsingItem itemKey={request.id} collapsed={leaving} testID={`wifi-request-item-${request.id}`}>
      <View
        testID={`wifi-request-${request.id}`}
        style={[
          { paddingVertical: space.lg - 2, paddingHorizontal: space.lg },
          separated ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.sep } : null,
        ]}
      >
        <View style={[styles.head, { gap: space.md }]}>
          <Avatar name={person.name} uri={person.avatarUrl} size={44} />
          <View style={styles.who}>
            <Text role="body" numberOfLines={2}>
              {person.name}
            </Text>
            <Text role="caption" tone="muted">
              {personMeta(person)}
            </Text>
          </View>
          {time !== '' ? (
            <Text role="caption" tone="muted" tabular>
              {time}
            </Text>
          ) : null}
        </View>

        <View
          accessible
          accessibilityLabel={changeLabel(request)}
          style={[styles.change, { marginTop: space.md, gap: space.sm - 2 }]}
          testID={`wifi-request-change-${request.id}`}
        >
          <Text role="subhead" tone="lagoon" tabular importantForAccessibility="no">
            {request.currentLimit}
          </Text>
          <Icon name="arrow-r" size={16} color={color.lagoon} />
          <Text role="subhead" tone="lagoon" tabular importantForAccessibility="no">
            {plural(request.requestedLimit, 'device')}
          </Text>
        </View>

        <Text role="subhead" testID={`wifi-request-reason-${request.id}`} style={{ marginTop: space.sm, marginBottom: space.md }}>
          {`“${request.reason}”`}
        </Text>

        <View style={[styles.actions, { gap: space.md - 2 }]}>
          <NeedsConnection offline={offline} style={styles.action}>
            <PressableScale
              testID={`wifi-reject-${request.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Reject ${person.name}`}
              accessibilityState={{ disabled: offline }}
              disabled={offline}
              onPress={() => onReject(request)}
              style={[
                styles.reject,
                {
                  paddingHorizontal: space.md + 2,
                  backgroundColor: offline ? color.fill : color.card,
                  borderColor: offline ? 'transparent' : color.dangerLine,
                },
              ]}
            >
              <Text role="subhead" tone={offline ? 'muted' : 'danger'}>
                Reject
              </Text>
            </PressableScale>
          </NeedsConnection>
          <NeedsConnection offline={offline} style={styles.action}>
            <Button
              testID={`wifi-approve-${request.id}`}
              label="Approve"
              size="sm"
              accessibilityLabel={`Approve ${person.name}, ${request.currentLimit} to ${plural(request.requestedLimit, 'device')}`}
              disabled={offline}
              onPress={() => onApprove(request)}
              style={{ minHeight: REQUEST_BUTTON_HEIGHT, borderRadius: REQUEST_BUTTON_HEIGHT / 2 }}
            />
          </NeedsConnection>
        </View>
      </View>
    </CollapsingItem>
  );
}

/** The loading look of one card: the same head, change line, two lines of reason and the two buttons' height. */
export function RequestCardSkeleton({ separated = false }: { separated?: boolean }) {
  const { color, space } = useTheme();
  return (
    <View
      style={[
        { paddingVertical: space.lg - 2, paddingHorizontal: space.lg },
        separated ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.sep } : null,
      ]}
    >
      <View style={[styles.head, { gap: space.md, alignItems: 'center' }]}>
        <Skeleton circle width={44} height={44} />
        <View style={styles.who}>
          <Skeleton width={140} height={17} />
          <View style={{ height: space.xs }} />
          <Skeleton width={110} height={13} />
        </View>
      </View>
      <View style={{ height: space.md }} />
      <Skeleton width={96} height={15} />
      <View style={{ height: space.sm }} />
      <Skeleton height={15} />
      <View style={{ height: space.xs }} />
      <Skeleton width="70%" height={15} />
      <View style={{ height: space.md }} />
      <View style={[styles.actions, { gap: space.md - 2 }]}>
        <Skeleton height={REQUEST_BUTTON_HEIGHT} radius={REQUEST_BUTTON_HEIGHT / 2} style={styles.action} />
        <Skeleton height={REQUEST_BUTTON_HEIGHT} radius={REQUEST_BUTTON_HEIGHT / 2} style={styles.action} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start' },
  who: { flex: 1, minWidth: 0 },
  change: { flexDirection: 'row', alignItems: 'center' },
  actions: { flexDirection: 'row' },
  action: { flex: 1 },
  reject: {
    minHeight: REQUEST_BUTTON_HEIGHT,
    borderRadius: REQUEST_BUTTON_HEIGHT / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
