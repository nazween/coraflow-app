import React, { createRef } from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { SIGNATURE_CHANGE_DELAY_MS, SIGNATURE_HINT, SignaturePad, type SignaturePadHandle } from '../SignaturePad';
import { SIGNATURE_DATA_URL_PREFIX, SIGNATURE_MAX_BYTES, SIGNATURE_MAX_WIDTH, SignatureTooLargeError, base64Bytes } from '../signatureExport';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@shopify/react-native-skia', () => require('../testing/skiaFake').skiaModule);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fake = require('../testing/skiaFake') as typeof import('../testing/skiaFake');

beforeEach(() => {
  jest.useFakeTimers();
  fake.reset();
});
afterEach(() => jest.useRealTimers());

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

/** One finger down, along a short line, and up. */
function draw(from: [number, number] = [20, 30], to: [number, number] = [200, 90]) {
  return act(async () => {
    fireGestureHandler(getByGestureTestId('signature-pad-pan'), [
      { state: State.BEGAN, x: from[0], y: from[1] },
      { state: State.ACTIVE, x: from[0], y: from[1] },
      { x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2 + 20 },
      { x: to[0], y: to[1] },
      { state: State.END, x: to[0], y: to[1] },
    ]);
  });
}

const strokes = () => screen.queryAllByTestId('skia-path');
const ref = () => createRef<SignaturePadHandle>();

describe.each(SCHEMES)('SignaturePad in %s', (scheme, colors) => {
  it('is an empty pad that says where to sign, with a Clear button that has nothing to clear yet', async () => {
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} />, { scheme });

    expect(screen.getByText('Sign here')).toBeTruthy();
    expect(strokes()).toHaveLength(0);
    expect(pad.current?.isEmpty()).toBe(true);
    expect(screen.getByRole('button', { name: 'Clear signature' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('is labelled for VoiceOver with what it is, whether it is signed, and how to start again', async () => {
    await renderThemed(<SignaturePad />, { scheme });
    const pad = screen.getByLabelText('Signature pad');
    expect(pad.props.accessible).toBe(true);
    expect(pad.props.accessibilityHint).toBe(SIGNATURE_HINT);
    expect(pad.props.accessibilityValue).toEqual({ text: 'Empty' });

    await draw();
    expect(screen.getByLabelText('Signature pad').props.accessibilityValue).toEqual({ text: 'Signed' });
  });

  it('can be named for the one signing: "HOD signature pad"', async () => {
    await renderThemed(<SignaturePad accessibilityLabel="HOD signature pad" />, { scheme });
    expect(screen.getByLabelText('HOD signature pad')).toBeTruthy();
  });

  it('draws what a finger draws, in the theme text colour on the card colour', async () => {
    await renderThemed(<SignaturePad />, { scheme });
    await draw();

    expect(strokes()).toHaveLength(1);
    expect(strokes()[0].props.color).toBe(colors.text);
    expect(strokes()[0].props.strokeWidth).toBe(3);
    expect(String(strokes()[0].props.path)).toMatch(/^M20 30/);
    expect(screen.queryByText('Sign here')).toBeNull();
    expect(flat(screen.getByLabelText('Signature pad').props.style)).toMatchObject({ backgroundColor: colors.card, height: 200 });
  });

  it('exports black ink on a transparent background, whatever the screen looks like', async () => {
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} />, { scheme });
    await draw();

    const url = await pad.current?.toDataUrl();
    expect(url?.startsWith(SIGNATURE_DATA_URL_PREFIX)).toBe(true);
    expect(fake.drawn[0].inkColor).toBe('color(#000000)');
    expect(fake.drawn[0].cleared).toBe('color(#00000000)');
  });
});

describe('SignaturePad drawing', () => {
  it('draws several strokes, one path each', async () => {
    await renderThemed(<SignaturePad />);
    await draw([10, 10], [100, 10]);
    await draw([10, 50], [100, 50]);
    await draw([10, 90], [100, 90]);
    expect(strokes()).toHaveLength(3);
  });

  it('shows the stroke while the finger is still down', async () => {
    await renderThemed(<SignaturePad />);
    await act(async () => {
      fireGestureHandler(getByGestureTestId('signature-pad-pan'), [
        { state: State.BEGAN, x: 5, y: 5 },
        { state: State.ACTIVE, x: 5, y: 5 },
        { x: 40, y: 40 },
      ]);
    });
    expect(strokes()).toHaveLength(1);
    expect(screen.queryByText('Sign here')).toBeNull();
  });

  it('tells the screen when a finger starts and stops drawing, so it can stop scrolling', async () => {
    const onDrawingChange = jest.fn();
    await renderThemed(<SignaturePad onDrawingChange={onDrawingChange} />);
    await draw();
    expect(onDrawingChange.mock.calls).toEqual([[true], [false]]);
  });

  it('reports the end of drawing when the pad is cleared in the middle of a stroke, so a locked ScrollView is let go', async () => {
    const pad = ref();
    // The screen clears the pad while the finger is still down (a second finger on Clear, or its own ref.clear()).
    const onDrawingChange = jest.fn((drawing: boolean) => {
      if (drawing) pad.current?.clear();
    });
    await renderThemed(<SignaturePad ref={pad} onDrawingChange={onDrawingChange} />);
    await draw();
    // The lift finds no stroke, but the screen was still told that drawing ended, exactly once.
    expect(onDrawingChange.mock.calls).toEqual([[true], [false]]);
    expect(pad.current?.isEmpty()).toBe(true);
    expect(strokes()).toHaveLength(0);
  });

  it('keeps a tap as a dot', async () => {
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} />);
    await act(async () => {
      fireGestureHandler(getByGestureTestId('signature-pad-pan'), [
        { state: State.BEGAN, x: 50, y: 60 },
        { state: State.FAILED, x: 50, y: 60 },
      ]);
    });
    expect(pad.current?.isEmpty()).toBe(false);
    expect(strokes()).toHaveLength(1);
    expect(String(strokes()[0].props.path)).toBe('M50 60L50.01 60');
  });

  it('ignores a finger that does not move', async () => {
    await renderThemed(<SignaturePad />);
    await act(async () => {
      fireGestureHandler(getByGestureTestId('signature-pad-pan'), [
        { state: State.BEGAN, x: 5, y: 5 },
        { state: State.ACTIVE, x: 5, y: 5 },
        { x: 5.2, y: 5.2 },
        { x: 5.4, y: 5.1 },
        { state: State.END, x: 5.4, y: 5.1 },
      ]);
    });
    // A single point: a dot.
    expect(String(strokes()[0].props.path)).toMatch(/^M5 5L5\.01 5$/);
  });

  it('takes one finger only', async () => {
    await renderThemed(<SignaturePad />);
    expect(getByGestureTestId('signature-pad-pan').config.maxPointers).toBe(1);
  });

  it('does not draw when it is disabled, and cannot be cleared', async () => {
    await renderThemed(<SignaturePad disabled />);
    expect(getByGestureTestId('signature-pad-pan').config.enabled).toBe(false);
    expect(screen.getByLabelText('Signature pad').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Clear signature' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('has the height and the line width it is given', async () => {
    await renderThemed(<SignaturePad height={120} strokeWidth={5} placeholder="Sign in the box" />);
    expect(flat(screen.getByLabelText('Signature pad').props.style).height).toBe(120);
    expect(screen.getByText('Sign in the box')).toBeTruthy();
    await draw();
    expect(strokes()[0].props.strokeWidth).toBe(5);
  });
});

describe('SignaturePad onChange', () => {
  it('sends the picture a moment after a stroke ends, once for quick strokes', async () => {
    const onChange = jest.fn();
    await renderThemed(<SignaturePad onChange={onChange} />);

    await draw([10, 10], [100, 10]);
    expect(onChange).not.toHaveBeenCalled();
    await advance(SIGNATURE_CHANGE_DELAY_MS - 50);
    await draw([10, 50], [100, 50]);
    await advance(SIGNATURE_CHANGE_DELAY_MS - 1);
    expect(onChange).not.toHaveBeenCalled();
    await advance(1);
    await advance(0);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(String(onChange.mock.calls[0][0]).startsWith(SIGNATURE_DATA_URL_PREFIX)).toBe(true);
    // Both strokes are in the one picture.
    expect(fake.drawn).toHaveLength(1);
    expect(fake.drawn[0].paths).toHaveLength(2);
  });

  it('fires with null at once when the pad is cleared, and never sends the picture of what was wiped', async () => {
    const onChange = jest.fn();
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} onChange={onChange} />);
    await draw();
    await advance(SIGNATURE_CHANGE_DELAY_MS);
    await advance(0);
    expect(onChange).toHaveBeenCalledTimes(1);

    await act(async () => pad.current?.clear());
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(pad.current?.isEmpty()).toBe(true);
    expect(strokes()).toHaveLength(0);
    expect(screen.getByText('Sign here')).toBeTruthy();

    // A stroke followed at once by Clear: the stroke's picture never arrives.
    await draw();
    await act(async () => pad.current?.clear());
    await advance(1000);
    expect(onChange.mock.calls.map((call) => call[0] === null)).toEqual([false, true, true]);
  });

  it('clears with the Clear button', async () => {
    const onChange = jest.fn();
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} onChange={onChange} />);
    await draw();
    const clear = screen.getByRole('button', { name: 'Clear signature' });
    expect(clear.props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(clear);
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(pad.current?.isEmpty()).toBe(true);
    expect(screen.getByRole('button', { name: 'Clear signature' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('says nothing for a clear of an empty pad', async () => {
    const onChange = jest.fn();
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} onChange={onChange} />);
    await act(async () => pad.current?.clear());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not report a signature that is too detailed, and says why when asked for it', async () => {
    fake.setBytesPerPixel(60);
    const onChange = jest.fn();
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} onChange={onChange} />);
    await draw();
    await advance(SIGNATURE_CHANGE_DELAY_MS);
    await advance(0);
    expect(onChange).not.toHaveBeenCalled();
    await expect(pad.current?.toDataUrl()).rejects.toBeInstanceOf(SignatureTooLargeError);
  });
});

describe('SignaturePad without onChange', () => {
  it('does not draw the picture after a stroke when nobody listens, only when toDataUrl() is asked', async () => {
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} />);
    await draw();
    await advance(SIGNATURE_CHANGE_DELAY_MS);
    await advance(0);
    expect(fake.drawn).toHaveLength(0);
    await expect(pad.current?.toDataUrl()).resolves.toMatch(/^data:image\/png;base64,/);
    expect(fake.drawn).toHaveLength(1);
  });
});

describe('SignaturePad.toDataUrl', () => {
  it('resolves null for an empty pad', async () => {
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} />);
    await expect(pad.current?.toDataUrl()).resolves.toBeNull();
    expect(fake.drawn).toHaveLength(0);
  });

  it('resolves a PNG data URL no wider than 1200 pixels and no bigger than 200 KB, drawing smaller until it fits', async () => {
    // A dense scribble: the first picture is too big, so the export has to shrink it.
    fake.setBytesPerPixel(1.5);
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} />);
    await draw([5, 5], [330, 190]);

    const url = (await pad.current?.toDataUrl()) as string;
    expect(url).toMatch(/^data:image\/png;base64,/);
    expect(base64Bytes(url.slice(SIGNATURE_DATA_URL_PREFIX.length))).toBeLessThanOrEqual(SIGNATURE_MAX_BYTES);
    expect(fake.drawn.length).toBeGreaterThan(1);
    for (const picture of fake.drawn) expect(picture.width).toBeLessThanOrEqual(SIGNATURE_MAX_WIDTH);
  });

  it('draws once for as many questions as there are, until the pad changes', async () => {
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} />);
    await draw();
    const first = await pad.current?.toDataUrl();
    const second = await pad.current?.toDataUrl();
    expect(second).toBe(first);
    expect(fake.drawn).toHaveLength(1);

    await draw([10, 120], [120, 150]);
    await pad.current?.toDataUrl();
    expect(fake.drawn).toHaveLength(2);
    expect(fake.drawn[1].paths).toHaveLength(2);
  });

  it('is null again after Clear', async () => {
    const pad = ref();
    await renderThemed(<SignaturePad ref={pad} />);
    await draw();
    await act(async () => pad.current?.clear());
    await expect(pad.current?.toDataUrl()).resolves.toBeNull();
  });
});
