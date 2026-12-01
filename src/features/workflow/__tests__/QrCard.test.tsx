import React from 'react';
import { screen } from '@testing-library/react-native';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { QR_INK, QR_PAPER, QUIET_ZONE_MODULES, QrCard, moduleCount, qrGeometry } from '../QrCard';

const HIDDEN = { includeHiddenElements: true } as const;

describe('moduleCount', () => {
  it('counts the modules of a code: 21 for the smallest, more for a longer value', () => {
    // A short value fits the smallest code (21 modules); 200 characters need a bigger one.
    expect(moduleCount('GP-TEST-0001')).toBe(21);
    expect(moduleCount('x')).toBe(21);
    expect(moduleCount('A'.repeat(200))!).toBeGreaterThan(moduleCount('GP-TEST-0001')!);
  });

  it('answers null for a value too long to draw, instead of throwing', () => {
    expect(moduleCount('A'.repeat(5000))).toBeNull();
  });
});

describe('qrGeometry', () => {
  it.each([21, 25, 29, 41, 57])('leaves a quiet zone of exactly 4 modules on every side for a code of %i modules', (modules) => {
    const { side, quietZone, module } = qrGeometry(modules, 220);
    // The library draws the code in `side` units inside a box of side + 2 * quietZone, scaled into `side` points.
    const scale = side / (side + 2 * quietZone);
    const drawnModule = (side / modules) * scale;
    const drawnQuiet = quietZone * scale;

    expect(drawnModule).toBeCloseTo(module, 6);
    expect(drawnQuiet / drawnModule).toBeCloseTo(QUIET_ZONE_MODULES, 6);
    expect(QUIET_ZONE_MODULES).toBe(4);
    // Whole points per module, and never bigger than asked for.
    expect(Number.isInteger(module)).toBe(true);
    expect(side).toBeLessThanOrEqual(220);
    expect(side).toBe(module * (modules + 8));
  });

  it('keeps at least one point per module for a big code in a small space', () => {
    expect(qrGeometry(177, 100).module).toBe(1);
  });

  it('has a fixed share of quiet zone when the module count is unknown', () => {
    expect(qrGeometry(null, 200)).toMatchObject({ side: 200, quietZone: 16 });
  });
});

describe.each(SCHEMES)('QrCard in %s', (scheme, colors) => {
  const draw = () => renderThemed(<QrCard value="GP-TEST-0001" label="Gate pass GP-TEST-0001" caption="Show this at the gate" />, { scheme });

  it('draws the value as a code on a white plate in both colour schemes', async () => {
    await draw();
    const plate = screen.getByTestId('qr-card-plate');
    expect(flat(plate.props.style).backgroundColor).toBe(QR_PAPER);
    expect(QR_PAPER).toBe('#FFFFFF');
    expect(QR_INK).toBe('#000000');
    // The page colour of the scheme is not the plate colour: the plate stays white even in dark mode.
    if (scheme === 'dark') expect(colors.card).not.toBe(QR_PAPER);
    expect(screen.getByTestId('qr-card-code', HIDDEN)).toBeTruthy();
  });

  it('gives the drawing a four-module quiet zone: the box is the code plus 4 modules on each side', async () => {
    await draw();
    const svg = screen.getByTestId('qr-card-code', HIDDEN);
    const modules = moduleCount('GP-TEST-0001')!;
    const { side, quietZone, module } = qrGeometry(modules, 220);
    expect(svg.props.width).toBe(side);
    expect(svg.props.vbWidth).toBeCloseTo(side + 2 * quietZone, 6);
    expect(svg.props.minX).toBeCloseTo(-quietZone, 6);
    // Counted in modules as drawn: (side + 2 * quietZone) / (side / modules) modules across in the viewBox.
    expect(svg.props.vbWidth / (side / modules)).toBeCloseTo(modules + 2 * QUIET_ZONE_MODULES, 6);
    expect(Number.isInteger(module)).toBe(true);
  });

  it('shows the value as text under the code, and the caption', async () => {
    await draw();
    expect(screen.getByText('GP-TEST-0001')).toBeTruthy();
    expect(flat(screen.getByText('GP-TEST-0001').props.style)).toMatchObject({ color: colors.lagoon, fontVariant: ['tabular-nums'] });
    expect(screen.getByText('Show this at the gate')).toBeTruthy();
  });

  it('is announced as "QR code for <label>"', async () => {
    await draw();
    expect(screen.getByLabelText('QR code for Gate pass GP-TEST-0001')).toBeTruthy();
    expect(screen.getByRole('image', { name: 'QR code for Gate pass GP-TEST-0001' })).toBeTruthy();
  });

  it('draws a square code', async () => {
    await draw();
    const svg = screen.getByTestId('qr-card-code', HIDDEN);
    expect(svg.props.height).toBe(svg.props.width);
    expect(svg.props.vbHeight).toBe(svg.props.vbWidth);
  });

  it('says so, and still shows the number, when the value is too long to draw', async () => {
    await renderThemed(<QrCard value={'A'.repeat(5000)} label="Long" />, { scheme });
    expect(screen.getByText("We couldn't draw the code. Read out the number instead.")).toBeTruthy();
    expect(screen.queryByTestId('qr-card-plate')).toBeNull();
    expect(screen.getByTestId('qr-card-value')).toBeTruthy();
  });

  it('works with no connection: it is drawn on the phone, with nothing fetched', async () => {
    const fetchSpy = jest.fn();
    const original = globalThis.fetch;
    globalThis.fetch = fetchSpy as never;
    try {
      await draw();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = original;
    }
  });
});
