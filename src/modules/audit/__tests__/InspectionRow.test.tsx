/**
 * One inspection row on its own (the rows of the audit home and the inspections list): the score pill, which the module draws itself so that
 * its digits are equal-width, and the Delete button it hands to the confirm question.
 */
import React from 'react';
import type { StyleProp } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import type { ReactTestRendererJSON as JsonNode } from 'react-test-renderer';

import { Pill, Row } from '@/ui';
import { flat, renderThemed, SCHEMES } from '@/ui/primitives/testing';

import { InspectionRow, ScorePill, scoreTone } from '../core/components/InspectionRow';
import { rawInspection } from '../core/testing/fixtures';
import { parseInspectionSummary, type InspectionSummary } from '../schemas';

type Json = JsonNode | JsonNode[] | null;

/** The elements among a node's children (the rest is text). */
const elementsOf = (node: JsonNode): JsonNode[] =>
  (node.children ?? []).filter((child): child is JsonNode => typeof child === 'object' && child !== null && 'props' in child);

/** Every element at and under `root` that carries the testID, in reading order. */
function withTestID(root: Json, testID: string): JsonNode[] {
  const found: JsonNode[] = [];
  const visit = (node: Json): void => {
    if (node === null) return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node.props.testID === testID) found.push(node);
    elementsOf(node).forEach(visit);
  };
  visit(root);
  return found;
}

const styleOf = (node: JsonNode): Record<string, unknown> => flat(node.props.style as StyleProp<object> | undefined);

/** Every stroke an icon draws, at any depth: its colour as the SVG view holds it (0xFF followed by the RGB) and its width. */
function strokesOf(node: JsonNode): [number | undefined, unknown][] {
  const own: [number | undefined, unknown][] = 'stroke' in node.props ? [[node.props.stroke?.payload, node.props.strokeWidth]] : [];
  return [...own, ...elementsOf(node).flatMap(strokesOf)];
}

/** A pill's parts from the rendered tree: its box, its icon (the SVG and each stroke in it) and its word. */
function partsOf(pill: JsonNode) {
  const [icon, text, ...rest] = elementsOf(pill);
  return {
    box: styleOf(pill),
    icon: { testID: icon.props.testID, width: icon.props.width, height: icon.props.height, strokes: strokesOf(icon) },
    text: styleOf(text),
    textProps: text.props,
    more: rest.length,
  };
}

/** The colour of an icon's stroke as the SVG view holds it: opaque, then red, green and blue. */
const strokePayload = (hex: string): number => parseInt(`FF${hex.slice(1)}`, 16);

/** What makes a pill look the way it does, apart from its colour (the colour is checked against the theme by name). */
const BOX = ['flexDirection', 'alignItems', 'gap', 'minHeight', 'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'borderWidth', 'borderRadius'] as const;

function pick(source: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((key) => [key, source[key]]));
}

/** The style a PressableScale gives its native view, without the press animation it adds last. */
const ownStyleOf = (testID: string) => flat((screen.getByTestId(testID).props.style as readonly unknown[])[0] as StyleProp<object> | undefined);

describe.each(SCHEMES)('the score pill in the %s scheme', (scheme, colors) => {
  it.each([
    ['teal', 95, 'tealTint', 'tealInk'],
    ['sky', 75, 'skyTint', 'skyInk'],
    ['coral', 40, 'coralTint', 'coralInk'],
  ] as const)('looks like the kit pill of the same %s tone, with equal-width digits', async (tone, value, fill, ink) => {
    const { toJSON } = await renderThemed(
      <>
        <Pill testID="kit" label="95%" icon="chart" tone={tone} />
        <ScorePill testID="score" score={value} />
      </>,
      { scheme },
    );
    const [kitPill] = withTestID(toJSON(), 'kit');
    const [scorePill] = withTestID(toJSON(), 'score');
    const kit = partsOf(kitPill);
    const score = partsOf(scorePill);

    // The same box and tint, so the score pill sits beside the status pill as one family.
    expect(pick(score.box, BOX)).toEqual(pick(kit.box, BOX));
    expect(score.box.backgroundColor).toBe(colors[fill]);
    expect(kit.box.backgroundColor).toBe(colors[fill]);
    expect(score.more).toBe(0);
    // The same icon, in the tone's ink at the pill's stroke.
    expect(score.icon).toEqual(kit.icon);
    expect(score.icon.testID).toBe('icon-chart');
    expect(score.icon.strokes.length).toBeGreaterThan(0);
    for (const [stroke] of score.icon.strokes) expect(stroke).toBe(strokePayload(colors[ink]));
    // The same word in the same ink and type, in digits of one width. That is the one difference from the kit's pill.
    const { fontVariant: scoreVariant, ...scoreText } = score.text;
    const { fontVariant: kitVariant, ...kitText } = kit.text;
    expect(scoreText).toEqual(kitText);
    expect(score.text.color).toBe(colors[ink]);
    expect(kitVariant).toBeUndefined();
    expect(scoreVariant).toEqual(['tabular-nums']);
    expect(score.textProps.maxFontSizeMultiplier).toBe(kit.textProps.maxFontSizeMultiplier);
  });

  it('says "Score" and the number to a screen reader', async () => {
    await renderThemed(<ScorePill testID="score" score={92.5} />, { scheme });
    expect(screen.getByTestId('score').props).toMatchObject({ accessible: true, accessibilityRole: 'text', accessibilityLabel: 'Score 93%' });
  });
});

describe('ScorePill', () => {
  const completed = (score: number | null) => parseInspectionSummary(rawInspection(2, { status: 'completed', score })) as InspectionSummary;

  it('is teal from 90, sky from 70 and coral below that', () => {
    expect(scoreTone(90)).toBe('teal');
    expect(scoreTone(89.9)).toBe('sky');
    expect(scoreTone(70)).toBe('sky');
    expect(scoreTone(69.9)).toBe('coral');
  });

  it('draws nothing for an inspection that has no score yet', async () => {
    await renderThemed(
      <>
        <ScorePill testID="none" score={null} />
        <ScorePill testID="none-yet" score={completed(null).score} />
      </>,
    );
    expect(screen.queryByTestId('none')).toBeNull();
    expect(screen.queryByTestId('none-yet')).toBeNull();
  });
});

describe('InspectionRow', () => {
  const completed = () =>
    parseInspectionSummary(
      rawInspection(2, { status: 'completed', score: '92.50', started_at: '2026-11-21 10:00:00', completed_at: '2026-11-21 11:00:00' }),
    ) as InspectionSummary;

  it('starts its icon where a row of the kit starts, so it lines up with the other lists and with the skeleton shown while it loads', async () => {
    await renderThemed(
      <>
        <Row testID="kit-row" icon="clip" title="A kit row" onPress={() => {}} />
        <InspectionRow inspection={completed()} onOpen={() => {}} />
      </>,
    );
    expect(ownStyleOf('audit-inspection-2').paddingStart).toBe(ownStyleOf('kit-row').paddingStart);
    expect(ownStyleOf('audit-inspection-2').paddingEnd).toBe(ownStyleOf('kit-row').paddingEnd);
    expect(ownStyleOf('audit-inspection-2').paddingStart).toBe(16);
  });

  it('hands its Delete button to whoever asks for the deletion, so the confirm question can return a screen reader to it', async () => {
    const onDelete = jest.fn();
    await renderThemed(<InspectionRow inspection={completed()} onOpen={() => {}} onDelete={onDelete} />);
    fireEvent.press(screen.getByTestId('audit-inspection-delete-2'));
    expect(onDelete).toHaveBeenCalledTimes(1);
    const [inspection, opener] = onDelete.mock.calls[0] as [InspectionSummary, { current?: { props?: { testID?: string } } } | undefined];
    expect(inspection.id).toBe(2);
    expect(opener?.current?.props?.testID).toBe('audit-inspection-delete-2');
  });
});
