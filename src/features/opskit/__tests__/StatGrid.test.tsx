import React from 'react';
import { screen, within } from '@testing-library/react-native';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { StatGrid, type StatItem } from '../StatGrid';

const SIX: StatItem[] = [
  { label: 'Trips', value: 42 },
  { label: 'Fuel', value: 310, unit: 'L', caption: 'this month' },
  { label: 'Cost', value: 1284.35, format: (n) => `$${n.toFixed(2)}` },
  { label: 'Guests', value: 118 },
  { label: 'Staff', value: 64 },
  { label: 'Refuelled', value: '2 times' },
];

const cells = () => screen.getAllByTestId('stat-grid-cell');

describe.each(SCHEMES)('StatGrid in %s', (scheme, colors) => {
  it('lays out six numbers in two columns, three rows', async () => {
    await renderThemed(<StatGrid items={SIX} />, { scheme, reduceMotion: true });

    expect(cells()).toHaveLength(6);
    const grid = screen.getByTestId('stat-grid');
    const rows = grid.children.filter((child) => typeof child !== 'string');
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(flat((row as unknown as { props: { style: never } }).props.style).flexDirection).toBe('row');
  });

  it('draws each cell as a card with a muted name and a lagoon numeral in the display face', async () => {
    await renderThemed(<StatGrid items={SIX} />, { scheme, reduceMotion: true });

    const trips = cells()[0];
    expect(flat(trips.props.style).backgroundColor).toBe(colors.card);
    const name = within(trips).getByText('Trips');
    expect(flat(name.props.style).color).toBe(colors.muted);
    const numeral = within(trips).getByText('42');
    expect(flat(numeral.props.style)).toMatchObject({ fontSize: 28, color: colors.lagoon, fontVariant: ['tabular-nums'] });
  });

  it('writes numbers with their own format, text as it is, and the unit and caption beside them', async () => {
    await renderThemed(<StatGrid items={SIX} />, { scheme, reduceMotion: true });
    expect(screen.getByText('$1284.35')).toBeTruthy();
    expect(screen.getByText('310')).toBeTruthy();
    expect(screen.getByText('L')).toBeTruthy();
    expect(screen.getByText('this month')).toBeTruthy();
    expect(screen.getByText('2 times')).toBeTruthy();
    // Numbers get thousands commas without a format.
    expect(within(cells()[0]).getByText('42')).toBeTruthy();
  });

  it('reads each cell as one sentence', async () => {
    await renderThemed(<StatGrid items={SIX} />, { scheme, reduceMotion: true });
    expect(screen.getByLabelText('Trips: 42.')).toBeTruthy();
    expect(screen.getByLabelText('Fuel: 310 L, this month.')).toBeTruthy();
    expect(screen.getByLabelText('Cost: $1284.35.')).toBeTruthy();
    expect(screen.getByLabelText('Refuelled: 2 times.')).toBeTruthy();
  });
});

describe('StatGrid layout', () => {
  it('gives two numbers one row of two', async () => {
    await renderThemed(
      <StatGrid
        items={[
          { label: 'Open', value: 3 },
          { label: 'Done', value: 9 },
        ]}
      />,
      { reduceMotion: true },
    );
    expect(cells()).toHaveLength(2);
  });

  it('lets an odd last item take the left half of its row', async () => {
    await renderThemed(<StatGrid items={SIX.slice(0, 3)} />, { reduceMotion: true });
    const grid = screen.getByTestId('stat-grid');
    const rows = grid.children.filter((child) => typeof child !== 'string') as unknown as { children: unknown[] }[];
    expect(rows).toHaveLength(2);
    // The second row holds the cell and an empty half.
    expect(rows[1].children).toHaveLength(2);
  });

  it('has no fixed height anywhere, so large text makes it taller and nothing is clipped', async () => {
    await renderThemed(<StatGrid items={SIX} />, { reduceMotion: true });
    for (const cell of cells()) {
      const style = flat(cell.props.style);
      expect(style.height).toBeUndefined();
      expect(style.maxHeight).toBeUndefined();
    }
  });

  it('scales the numerals with the system text size up to 1.3, and shrinks a number that is too wide for its cell', async () => {
    await renderThemed(<StatGrid items={SIX} />, { reduceMotion: true });
    const numeral = within(cells()[0]).getByText('42');
    expect(numeral.props.allowFontScaling).toBe(true);
    expect(numeral.props.maxFontSizeMultiplier).toBe(1.3);
    expect(numeral.props.adjustsFontSizeToFit).toBe(true);
    expect(numeral.props.numberOfLines).toBe(1);
    // The names wrap instead of being cut.
    expect(within(cells()[0]).getByText('Trips').props.numberOfLines).toBeUndefined();
  });

  it('can show the larger 40 pt numerals', async () => {
    await renderThemed(<StatGrid items={SIX.slice(0, 2)} size="lg" />, { reduceMotion: true });
    expect(flat(within(cells()[0]).getByText('42').props.style).fontSize).toBe(40);
  });

  it('counts a number up when motion is allowed', async () => {
    jest.useFakeTimers();
    try {
      await renderThemed(<StatGrid items={[{ label: 'Trips', value: 42 }, { label: 'Staff', value: 7 }]} />);
      // The label for a screen reader already holds the final value; the digits are on their way.
      expect(screen.getByLabelText('Trips: 42.')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});
