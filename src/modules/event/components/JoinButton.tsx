import React from 'react';
import { View } from 'react-native';

import { Button, Card, Icon, Text, useTheme } from '@/ui';

import { BLOCKER_SENTENCE, LEADER_LINE, blockerOf } from '../format';
import type { EventItem } from '../types';

export interface JoinButtonProps {
  event: Pick<EventItem, 'mode' | 'joined' | 'can' | 'status' | 'starts_at' | 'ends_at' | 'seats_left' | 'team'>;
  /** The name of the team the person is on, for a team event they have joined. */
  teamName?: string | null;
  onJoin: () => void;
  /** Asks first (the screen's `leave` does), then leaves. */
  onLeave: () => void;
  /** Opens the team cards. */
  onChooseTeam: () => void;
  testID?: string;
}

/**
 * The one action of an event, by what the server says this person may do (`can`):
 *  - an individual event: "Join this event" (the primary action, a coral fill with black ink) when `can.join`, "Leave this
 *    event" when `can.leave`;
 *  - a team event the person has not joined: "Choose a team" when `can.join` (for a team event that means a team can be
 *    chosen now);
 *  - a team event the person is on: the team's name and "Leave this event", or for a team leader the line "Team leaders cannot
 *    leave their team.";
 *  - none of these: no button, and a line that says why a person who is not on the event cannot join ("This event is full.").
 */
export function JoinButton({ event, teamName, onJoin, onLeave, onChooseTeam, testID = 'event-join' }: JoinButtonProps) {
  const { color, space } = useTheme();

  if (event.mode === 'team' && event.joined) {
    return (
      <Card padded testID={`${testID}-team`}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md }}>
          <Icon name="people" size={20} color={color.lagoon} />
          <Text role="body" style={{ flex: 1 }} testID={`${testID}-team-name`}>
            {teamName ? `You're on ${teamName}` : "You're on a team"}
          </Text>
        </View>
        {event.can.leave ? (
          <Button testID={`${testID}-leave`} label="Leave this event" variant="secondary" block onPress={onLeave} accessibilityHint="Takes you off your team and gives your place back" />
        ) : (
          <Text role="subhead" tone="muted" testID={`${testID}-leader`}>
            {LEADER_LINE}
          </Text>
        )}
      </Card>
    );
  }

  if (event.can.join) {
    return event.mode === 'team' ? (
      <Button testID={`${testID}-choose`} label="Choose a team" icon="people" variant="primary" block onPress={onChooseTeam} accessibilityHint="Shows the teams you can join" />
    ) : (
      <Button testID={`${testID}-join`} label="Join this event" icon="plus" variant="primary" block onPress={onJoin} accessibilityHint="Reserves a place for you" />
    );
  }

  if (event.can.leave) {
    return <Button testID={`${testID}-leave`} label="Leave this event" variant="secondary" block onPress={onLeave} accessibilityHint="Gives your place back" />;
  }

  const blocker = event.joined ? null : blockerOf(event);
  if (!blocker) return null;
  return (
    <View testID={`${testID}-blocked`} style={{ paddingVertical: space.sm }}>
      <Text role="subhead" tone="muted" accessibilityRole="text" testID={`${testID}-reason`}>
        {BLOCKER_SENTENCE[blocker]}
      </Text>
    </View>
  );
}
