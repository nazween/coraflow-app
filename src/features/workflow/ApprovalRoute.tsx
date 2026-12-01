import React, { useEffect } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Card, Icon, Text, useTheme, type IconName } from '@/ui';

import type { Step } from './types';

/** The mockup's ".tl-dot": 30 pt round, a 16 pt icon; ".tl li" has 12 pt above and below and 14 pt between dot and words. */
const DOT = 30;
const DOT_ICON = 16;
const ROW_PAD_Y = 12;
const ROW_GAP = 14;
/** ".tl li:not(:last-child)::after": a 2 pt line from the bottom of the dot to the top of the next one. */
const CONNECTOR_WIDTH = 2;
const CONNECTOR_LEFT = (DOT - CONNECTOR_WIDTH) / 2;
const CONNECTOR_TOP = ROW_PAD_Y + DOT;
/** ".tl li.now .tl-dot::after": a 2 pt ring 6 pt outside the dot that breathes (scale .9 to 1.08, opacity .9 to .3) over 1.8 s. */
const RING_OUTSET = 6;
const RING_WIDTH = 2;
const BREATHE_MS = 1800;
const RING_SCALE_FROM = 0.9;
const RING_SCALE_TO = 1.08;
const RING_OPACITY_FROM = 0.9;
const RING_OPACITY_TO = 0.3;
/** ".tl": 6 pt above and below the list and 16 pt at the sides, inside the card. */
const LIST_PAD_Y = 6;
const LIST_PAD_X = 16;
/** The line under a step's label sits 2 pt below it. */
const CAPTION_GAP = 2;
/** The ring's still look under Reduce Motion: the start of the breath. */
const STILL_RING_OPACITY = RING_OPACITY_FROM;

export interface ApprovalRouteProps {
  steps: readonly Step[];
  /**
   * An icon for the dot of a step that has not been done, by the step's `key` (the mockup uses a person, a group and a
   * shield). Default: a clock for the step that waits for someone now, a dashed circle for the ones after it.
   */
  icons?: Readonly<Record<string, IconName>>;
  /**
   * Replaces the words a screen reader says for one step ("Head of department: approved by Sample Person"). Return
   * undefined to keep the default.
   */
  describeStep?: (step: Step) => string | undefined;
  /** Margins and width. The card is 16 pt in from the sides, with 20 pt below, unless this says otherwise. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** What happened at a step, as a lowercase phrase: "approved by Sample Person", "waiting for a decision". */
export function stepPhrase(step: Step): string {
  const by = step.by?.trim();
  switch (step.state) {
    case 'done':
      return by ? `approved by ${by}` : 'approved';
    case 'now':
      return by ? `waiting for ${by}` : 'waiting for a decision';
    case 'waiting':
      return 'not started yet';
    case 'rejected':
      return by ? `rejected by ${by}` : 'rejected';
  }
}

/** The line under a step's label: the phrase with a capital, then the time. "Approved by Sample Person · Sat 21 Nov, 10:12". */
export function stepCaption(step: Step): string {
  const phrase = stepPhrase(step);
  const at = step.at?.trim();
  const text = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  return at ? `${text} · ${at}` : text;
}

/** The sentence VoiceOver reads for a step, as one piece: "Head of department: approved by Sample Person, Sat 21 Nov. Reason". */
export function stepSentence(step: Step): string {
  const at = step.at?.trim();
  const remarks = step.remarks?.trim();
  return `${step.label}: ${stepPhrase(step)}${at ? `, ${at}` : ''}${remarks ? `. ${remarks}` : ''}`;
}

function iconFor(step: Step, icons: ApprovalRouteProps['icons']): IconName {
  switch (step.state) {
    case 'done':
      return 'check';
    case 'rejected':
      return 'x';
    case 'now':
      return icons?.[step.key] ?? 'clock';
    case 'waiting':
      return icons?.[step.key] ?? 'circle-dash';
  }
}

/** The ring around the dot of the step that waits for someone. It breathes; under Reduce Motion it stands still. */
function BreathingRing({ testID }: { testID: string }) {
  const { color, reduceMotion } = useTheme();
  const breath = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(breath);
      breath.set(0);
      return;
    }
    const half = {
      duration: BREATHE_MS / 2,
      easing: Easing.inOut(Easing.ease),
      // The app's own flag decides, so Reanimated does not snap the loop to its end.
      reduceMotion: ReduceMotion.Never,
    };
    breath.set(0);
    breath.set(withRepeat(withSequence(withTiming(1, half), withTiming(0, half)), -1, false, undefined, ReduceMotion.Never));
    return () => cancelAnimation(breath);
  }, [reduceMotion, breath]);

  const animated = useAnimatedStyle(() => ({
    opacity: RING_OPACITY_FROM + (RING_OPACITY_TO - RING_OPACITY_FROM) * breath.value,
    transform: [{ scale: RING_SCALE_FROM + (RING_SCALE_TO - RING_SCALE_FROM) * breath.value }],
  }));

  const ring = {
    position: 'absolute',
    top: -RING_OUTSET,
    left: -RING_OUTSET,
    width: DOT + 2 * RING_OUTSET,
    height: DOT + 2 * RING_OUTSET,
    borderRadius: (DOT + 2 * RING_OUTSET) / 2,
    borderWidth: RING_WIDTH,
    borderColor: color.sky,
  } as const;

  return reduceMotion ? (
    <View testID={testID} pointerEvents="none" style={[ring, { opacity: STILL_RING_OPACITY }]} />
  ) : (
    <Animated.View testID={testID} pointerEvents="none" style={[ring, animated]} />
  );
}

function Dot({ step, icon }: { step: Step; icon: IconName }) {
  const { color, solidInk } = useTheme();
  const look = {
    done: { fill: color.tealInk, ink: solidInk },
    now: { fill: color.card, ink: color.lagoon },
    waiting: { fill: color.fill, ink: color.muted },
    rejected: { fill: color.danger, ink: solidInk },
  }[step.state];

  return (
    <View
      testID={`route-dot-${step.key}`}
      style={{
        width: DOT,
        height: DOT,
        borderRadius: DOT / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: look.fill,
        // The mockup's inset ring of the step that waits now: 2 pt of lagoon.
        borderWidth: step.state === 'now' ? 2 : 0,
        borderColor: color.lagoon,
      }}
    >
      <Icon name={icon} size={DOT_ICON} color={look.ink} strokeWidth="strong" cutoutColor={look.fill} />
      {step.state === 'now' ? <BreathingRing testID={`route-ring-${step.key}`} /> : null}
    </View>
  );
}

/**
 * The mockup's ".tl": a timeline of an approval route. A step that is done is a teal-ink dot with a check, the step
 * that waits for someone now has a ring that breathes on a 1.8 s loop (still under Reduce Motion), the ones after it are
 * grey, and a refusal is a red dot with a cross. The line between two dots is teal after a finished step.
 *
 * Status is never colour alone: every dot has its own icon and every step says in words what happened. A screen reader
 * reads each step as one sentence ("Head of department: approved by Sample Person"), the list in order.
 */
export function ApprovalRoute({ steps, icons, describeStep, style, testID = 'approval-route' }: ApprovalRouteProps) {
  const { color, space } = useTheme();

  return (
    <Card style={[{ marginHorizontal: space.gutter, marginBottom: space.xl }, style]} testID={testID}>
      <View accessibilityRole="list" accessibilityLabel="Approval route" style={{ paddingVertical: LIST_PAD_Y, paddingHorizontal: LIST_PAD_X }}>
        {steps.map((step, index) => {
          const last = index === steps.length - 1;
          const remarks = step.remarks?.trim();
          return (
            <View
              key={step.key}
              testID={`route-step-${step.key}`}
              accessible
              accessibilityRole="text"
              accessibilityLabel={describeStep?.(step) ?? stepSentence(step)}
              style={{ flexDirection: 'row', gap: ROW_GAP, paddingVertical: ROW_PAD_Y }}
            >
              {last ? null : (
                <View
                  testID={`route-line-${step.key}`}
                  style={{
                    position: 'absolute',
                    left: CONNECTOR_LEFT,
                    top: CONNECTOR_TOP,
                    bottom: -ROW_PAD_Y,
                    width: CONNECTOR_WIDTH,
                    borderRadius: CONNECTOR_WIDTH / 2,
                    backgroundColor: step.state === 'done' ? color.tealInk : color.fill2,
                  }}
                />
              )}
              <Dot step={step} icon={iconFor(step, icons)} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text role="callout">{step.label}</Text>
                <Text role="caption" tone="muted" style={{ marginTop: CAPTION_GAP }}>
                  {stepCaption(step)}
                </Text>
                {remarks ? (
                  <Text role="caption" tone="muted" style={{ marginTop: CAPTION_GAP }}>
                    {remarks}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );
}
