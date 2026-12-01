import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { iconInk } from '@/ui/display/testing';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';
import { contrastRatio, darkColors, lightColors } from '@/ui/theme';

import { ApprovalRoute, stepCaption, stepPhrase, stepSentence } from '../ApprovalRoute';
import type { Step } from '../types';

const ROUTE: Step[] = [
  { key: 'submitted', label: 'Submitted', state: 'done', by: 'Alex Example', at: 'Sat 21 Nov, 10:12' },
  { key: 'hod', label: 'Head of department', state: 'now', remarks: 'Waiting for your decision' },
  { key: 'hr', label: 'HR', state: 'waiting' },
  { key: 'security', label: 'Security', state: 'rejected', by: 'Sam Sample', remarks: 'Pass expired' },
];

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

const ring = () => getAnimatedStyle(screen.getByTestId('route-ring-hod'));
const scaleOf = () => (ring().transform as { scale: number }[])[0].scale;
const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

describe('the words of a step', () => {
  it('reads "<label>: approved by <name>" for a done step, as the acceptance asks', () => {
    expect(stepSentence({ key: 'hod', label: 'Head of department', state: 'done', by: 'Sample Person' })).toBe(
      'Head of department: approved by Sample Person',
    );
  });

  it('has a phrase for every state, with or without a name', () => {
    expect(stepPhrase({ key: 'a', label: 'A', state: 'done' })).toBe('approved');
    expect(stepPhrase({ key: 'a', label: 'A', state: 'now' })).toBe('waiting for a decision');
    expect(stepPhrase({ key: 'a', label: 'A', state: 'now', by: 'Sam Sample' })).toBe('waiting for Sam Sample');
    expect(stepPhrase({ key: 'a', label: 'A', state: 'waiting' })).toBe('not started yet');
    expect(stepPhrase({ key: 'a', label: 'A', state: 'rejected' })).toBe('rejected');
    expect(stepPhrase({ key: 'a', label: 'A', state: 'rejected', by: 'Sam Sample' })).toBe('rejected by Sam Sample');
  });

  it('adds the time and the remarks to the sentence, and the time to the caption', () => {
    const step: Step = { key: 'a', label: 'HR', state: 'rejected', by: 'Sam Sample', at: 'Sat 21 Nov, 11:40', remarks: 'Clashes with roster' };
    expect(stepSentence(step)).toBe('HR: rejected by Sam Sample, Sat 21 Nov, 11:40. Clashes with roster');
    expect(stepCaption(step)).toBe('Rejected by Sam Sample · Sat 21 Nov, 11:40');
  });
});

describe.each(SCHEMES)('ApprovalRoute in %s', (scheme, colors) => {
  const solidInk = scheme === 'light' ? '#FFFFFF' : darkColors.bg;

  it('draws a dot per step: done is teal ink with a check, now has a ring, waiting is grey, rejected is danger with a cross', async () => {
    await renderThemed(<ApprovalRoute steps={ROUTE} />, { scheme });

    const dot = (key: string) => flat(screen.getByTestId(`route-dot-${key}`).props.style);
    expect(dot('submitted')).toMatchObject({ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.tealInk });
    expect(dot('hod')).toMatchObject({ backgroundColor: colors.card, borderWidth: 2, borderColor: colors.lagoon });
    expect(dot('hr')).toMatchObject({ backgroundColor: colors.fill });
    expect(dot('security')).toMatchObject({ backgroundColor: colors.danger });

    expect(iconInk('check')).toBe(solidInk.toUpperCase());
    expect(iconInk('x')).toBe(solidInk.toUpperCase());
    expect(iconInk('clock')).toBe(colors.lagoon.toUpperCase());
    expect(iconInk('circle-dash')).toBe(colors.muted.toUpperCase());
  });

  it('uses the icons it is given for a step that has not been done', async () => {
    await renderThemed(<ApprovalRoute steps={ROUTE.slice(0, 3)} icons={{ hod: 'me', hr: 'people' }} />, { scheme });
    expect(screen.getByTestId('icon-me', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('icon-people', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('icon-clock', { includeHiddenElements: true })).toBeNull();
  });

  it('shows the words of every state, so no status is colour alone', async () => {
    await renderThemed(<ApprovalRoute steps={ROUTE} />, { scheme });
    expect(screen.getByText('Approved by Alex Example · Sat 21 Nov, 10:12')).toBeTruthy();
    expect(screen.getByText('Waiting for a decision')).toBeTruthy();
    expect(screen.getByText('Waiting for your decision')).toBeTruthy();
    expect(screen.getByText('Not started yet')).toBeTruthy();
    expect(screen.getByText('Rejected by Sam Sample')).toBeTruthy();
    expect(screen.getByText('Pass expired')).toBeTruthy();
  });

  it('is read as one sentence per step, in order, inside a list', async () => {
    await renderThemed(<ApprovalRoute steps={ROUTE} />, { scheme });
    expect(screen.getByLabelText('Approval route')).toBeTruthy();
    expect(screen.getByLabelText('Submitted: approved by Alex Example, Sat 21 Nov, 10:12')).toBeTruthy();
    expect(screen.getByLabelText('Head of department: waiting for a decision. Waiting for your decision')).toBeTruthy();
    expect(screen.getByLabelText('HR: not started yet')).toBeTruthy();
    expect(screen.getByLabelText('Security: rejected by Sam Sample. Pass expired')).toBeTruthy();
  });

  it('lets a screen word a step itself', async () => {
    await renderThemed(
      <ApprovalRoute steps={ROUTE} describeStep={(step) => (step.key === 'submitted' ? 'Sent in by Alex Example' : undefined)} />,
      { scheme },
    );
    expect(screen.getByLabelText('Sent in by Alex Example')).toBeTruthy();
    expect(screen.getByLabelText('HR: not started yet')).toBeTruthy();
  });

  it('joins the dots with a 2 pt line that is teal ink after a done step and grey after the others, and none after the last', async () => {
    await renderThemed(<ApprovalRoute steps={ROUTE} />, { scheme });
    const line = (key: string) => flat(screen.getByTestId(`route-line-${key}`).props.style);
    expect(line('submitted')).toMatchObject({ width: 2, backgroundColor: colors.tealInk });
    expect(line('hod')).toMatchObject({ width: 2, backgroundColor: colors.fill2 });
    expect(line('hr')).toMatchObject({ backgroundColor: colors.fill2 });
    expect(screen.queryByTestId('route-line-security')).toBeNull();
  });

  it('puts the breathing ring only on the step that waits now: 2 pt, sky, 6 pt outside the dot', async () => {
    await renderThemed(<ApprovalRoute steps={ROUTE} />, { scheme });
    expect(screen.getAllByTestId(/^route-ring-/)).toHaveLength(1);
    expect(flat(screen.getByTestId('route-ring-hod').props.style)).toMatchObject({
      width: 42,
      height: 42,
      top: -6,
      left: -6,
      borderWidth: 2,
      borderColor: colors.sky,
    });
  });

  it('breathes on a 1.8 s loop: scale 0.9 to 1.08 and opacity 0.9 to 0.3, and back', async () => {
    await renderThemed(<ApprovalRoute steps={ROUTE} />, { scheme });
    await advance(16);
    const start = scaleOf();
    expect(start).toBeCloseTo(0.9, 1);
    expect(ring().opacity as number).toBeCloseTo(0.9, 1);

    await advance(884);
    expect(scaleOf()).toBeCloseTo(1.08, 1);
    expect(ring().opacity as number).toBeCloseTo(0.3, 1);

    await advance(900);
    expect(scaleOf()).toBeCloseTo(0.9, 1);
    expect(ring().opacity as number).toBeCloseTo(0.9, 1);

    // It goes round again: half way through the second breath the ring is out again.
    await advance(900);
    expect(scaleOf()).toBeCloseTo(1.08, 1);
  });

  it('stands still under Reduce Motion: no scale, no loop', async () => {
    await renderThemed(<ApprovalRoute steps={ROUTE} />, { scheme, reduceMotion: true });
    const still = flat(screen.getByTestId('route-ring-hod').props.style);
    expect(still.opacity).toBe(0.9);
    expect(still.transform).toBeUndefined();

    await advance(900);
    expect(flat(screen.getByTestId('route-ring-hod').props.style)).toEqual(still);
    await advance(900);
    expect(flat(screen.getByTestId('route-ring-hod').props.style)).toEqual(still);
  });

  it('scales its words with the text size, and lets a long remark wrap', async () => {
    const long: Step[] = [{ key: 'a', label: 'Head of department', state: 'waiting', remarks: 'A very long remark that has to wrap onto the next line.' }];
    await renderThemed(<ApprovalRoute steps={long} />, { scheme });
    const remark = screen.getByText('A very long remark that has to wrap onto the next line.');
    expect(remark.props.allowFontScaling).toBe(true);
    expect(remark.props.numberOfLines).toBeUndefined();
  });
});

describe('contrast', () => {
  it.each([
    ['light', lightColors, '#FFFFFF'],
    ['dark', darkColors, darkColors.bg],
  ] as const)('keeps every dot icon at 3:1 or better on its fill in %s', (_name, palette, solidInk) => {
    // Icons are not text, so the bar is 3:1: done and rejected carry the solid ink, now is lagoon on card, waiting is muted on fill.
    expect(contrastRatio(solidInk, palette.tealInk)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(solidInk, palette.danger)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(palette.lagoon, palette.card)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(palette.muted, palette.fill)).toBeGreaterThanOrEqual(3);
  });
});
