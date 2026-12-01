import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

import { SCHEMES, flat, renderThemed, themed } from '@/ui/primitives/testing';
import { iconInk } from '@/ui/display/testing';

import { formatCount } from '../CountUp';
import { WIDGET_ERROR_CAPTION, WIDGET_ONE_COLUMN_FROM, Widget, WidgetGrid, widgetLabel } from '../Widget';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });
const widget = () => screen.getByTestId('widget');
const hidden = { includeHiddenElements: true } as const;

describe('widgetLabel', () => {
  it.each([
    [{ label: 'Exit passes', value: '14', caption: 'waiting for you', opens: 'Exit passes' }, 'Exit passes: 14, waiting for you. Opens Exit passes.'],
    [{ label: 'League', value: 'Semifinal', opens: 'National League' }, 'League: Semifinal. Opens National League.'],
    [{ label: 'Tasks', caption: 'nothing open' }, 'Tasks: nothing open.'],
    [{ label: 'Tasks' }, 'Tasks.'],
    [{ label: 'Departures', value: '9', caption: 'leaving today', proposed: true }, 'Proposed, not on the web today. Departures: 9, leaving today.'],
    [{ label: 'Employees', state: 'loading' as const }, 'Employees: loading.'],
    [{ label: 'Open audits', state: 'error' as const, value: '4', opens: 'CoraAudit' }, "Open audits: couldn't load. Tap to try again."],
    [{ label: 'Open audits', state: 'error' as const, proposed: true }, "Proposed, not on the web today. Open audits: couldn't load. Tap to try again."],
  ])('reads %j as "%s"', (input, expected) => {
    expect(widgetLabel(input)).toBe(expected);
  });
});

describe.each(SCHEMES)('Widget in %s', (scheme, colors) => {
  it('is a card of at least 132 pt with 14 pt of padding, an 18 pt radius and the card colour', async () => {
    await renderThemed(<Widget icon="exit" label="Exit passes" value={14} caption="waiting for you" />, { scheme });
    expect(flat(widget().props.style)).toMatchObject({ minHeight: 132, padding: 14, borderRadius: 18, backgroundColor: colors.card, flexGrow: 1 });
  });

  it('has an icon square, a one-line name, a lagoon numeral at the bottom and a muted caption', async () => {
    await renderThemed(<Widget icon="exit" label="Exit passes" value={14} caption="waiting for you" />, { scheme });
    await advance(600);
    const name = screen.getByText('Exit passes');
    expect(flat(name.props.style)).toMatchObject({ color: colors.text, fontSize: 15 });
    expect(name.props.numberOfLines).toBe(1);

    const numeral = screen.getByText('14');
    expect(flat(numeral.props.style)).toMatchObject({ color: colors.lagoon, fontSize: 40 });
    expect(numeral.props.maxFontSizeMultiplier).toBe(1.3);
    expect(numeral.props.numberOfLines).toBe(1);
    expect(numeral.props.adjustsFontSizeToFit).toBe(true);

    const caption = screen.getByText('waiting for you');
    expect(flat(caption.props.style)).toMatchObject({ color: colors.muted, fontSize: 13 });
    expect(caption.props.numberOfLines).toBe(1);
    expect(iconInk('exit')).toBe(colors.lagoon.toUpperCase());
  });

  it('turns the icon square warm when something needs a look', async () => {
    await renderThemed(<Widget icon="exit" label="Exit passes" value={3} attention />, { scheme });
    const square = within(widget()).getByTestId('icon-exit', hidden).parent!;
    expect(flat(square.props.style)).toMatchObject({ width: 28, height: 28, borderRadius: 9, backgroundColor: colors.sand });
    expect(iconInk('exit')).toBe(colors.coralInk.toUpperCase());
  });

  it('has the quiet grey square by default', async () => {
    await renderThemed(<Widget icon="people" label="Employees" value={268} />, { scheme });
    const square = within(widget()).getByTestId('icon-people', hidden).parent!;
    expect(flat(square.props.style)).toMatchObject({ backgroundColor: colors.fill });
  });
});

describe('Widget numerals', () => {
  it('counts a number up from 0 in 500 ms', async () => {
    await renderThemed(<Widget icon="exit" label="Exit passes" value={268} />);
    expect(screen.getByText('0')).toBeTruthy();
    await advance(100);
    const early = Number(screen.getByText(/^\d+$/).props.children);
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(268);
    await advance(600);
    expect(screen.getByText('268')).toBeTruthy();
  });

  it('counts on from the old number when the value changes', async () => {
    const tree = (value: number) => <Widget icon="exit" label="Exit passes" value={value} />;
    const view = await renderThemed(tree(10));
    await advance(600);
    await view.rerender(themed(tree(40)));
    await advance(40);
    const now = Number(screen.getByText(/^\d+$/).props.children);
    expect(now).toBeGreaterThanOrEqual(10);
    expect(now).toBeLessThan(40);
    await advance(600);
    expect(screen.getByText('40')).toBeTruthy();
  });

  it('writes money with the formatter, in the 32 pt size, and shrinks to 27 pt when it is nine characters long', async () => {
    const money = (n: number) => `$${formatCount(n / 100, 2)}`;
    await renderThemed(<Widget icon="book" label="City ledger" value={5120} formatValue={money} />);
    await advance(600);
    expect(flat(screen.getByText('$51.20').props.style).fontSize).toBe(32);
    await screen.unmount();
    await renderThemed(<Widget icon="book" label="City ledger" value={512000} formatValue={money} />);
    await advance(600);
    expect(flat(screen.getByText('$5,120.00').props.style).fontSize).toBe(27);
  });

  it('shows text as it is, without counting: 32 pt for a short word, 27 pt for a long one', async () => {
    await renderThemed(<Widget icon="bed" label="My room" value="B-214" />);
    expect(flat(screen.getByText('B-214').props.style).fontSize).toBe(32);
    await screen.unmount();
    await renderThemed(<Widget icon="trophy" label="League" value="Semifinal" />);
    expect(flat(screen.getByText('Semifinal').props.style).fontSize).toBe(27);
  });

  it('adds a small muted unit after the number', async () => {
    await renderThemed(<Widget icon="hk" label="Housekeeping" value={61} unit="%" />);
    await advance(600);
    const unit = screen.getByText('%');
    expect(flat(unit.props.style)).toMatchObject({ fontSize: 17, marginLeft: 3 });
  });

  it('keeps a zero, with its caption', async () => {
    await renderThemed(<Widget icon="tasks" label="Tasks" value={0} caption="nothing open" />);
    await advance(600);
    expect(screen.getByText('0')).toBeTruthy();
    expect(screen.getByText('nothing open')).toBeTruthy();
  });

  it('shows the value at once under Reduce Motion', async () => {
    await renderThemed(<Widget icon="exit" label="Exit passes" value={268} />, { reduceMotion: true });
    expect(screen.getByText('268')).toBeTruthy();
  });
});

describe('Widget progress bar', () => {
  it('draws a 6 pt bar as wide as the share, in the teal ink on the grey track', async () => {
    await renderThemed(<Widget icon="hk" label="Housekeeping" value={61} progress={0.61} />);
    const bar = screen.getByTestId('widget-bar');
    expect(flat(bar.props.style)).toMatchObject({ width: '61%', height: '100%', backgroundColor: '#05756B' });
    expect(flat(bar.parent!.props.style)).toMatchObject({ height: 6, borderRadius: 3, backgroundColor: '#E9ECF0' });
  });

  it('holds the share between 0 and 1, and has no bar without one', async () => {
    await renderThemed(<Widget icon="hk" label="Housekeeping" value={61} progress={1.5} />);
    expect(flat(screen.getByTestId('widget-bar').props.style).width).toBe('100%');
    await screen.unmount();
    await renderThemed(<Widget icon="hk" label="Housekeeping" value={61} progress={Number.NaN} />);
    expect(flat(screen.getByTestId('widget-bar').props.style).width).toBe('0%');
    await screen.unmount();
    await renderThemed(<Widget icon="hk" label="Housekeeping" value={61} />);
    expect(screen.queryByTestId('widget-bar')).toBeNull();
  });
});

describe('Widget states', () => {
  it('shows skeletons for the number and the caption while it loads, with the real label', async () => {
    await renderThemed(<Widget icon="people" label="Employees" state="loading" />);
    expect(screen.getByText('Employees')).toBeTruthy();
    expect(screen.getAllByTestId('skeleton', hidden)).toHaveLength(2);
    expect(widget().props.accessibilityLabel).toBe('Employees: loading.');
    expect(widget().props.accessibilityState).toEqual({ busy: true });
  });

  it('shows an en dash and "Couldn\'t load · tap to retry" when it failed, and its press is the retry', async () => {
    const onPress = jest.fn();
    await renderThemed(<Widget icon="clip" label="Open audits" state="error" onPress={onPress} value={4} caption="inspections in progress" />);
    expect(screen.getByText('–')).toBeTruthy();
    expect(screen.getByText("Couldn't load · tap to retry")).toBeTruthy();
    expect(WIDGET_ERROR_CAPTION).toBe("Couldn't load · tap to retry");
    expect(screen.queryByText('4')).toBeNull();
    expect(screen.queryByText('inspections in progress')).toBeNull();
    expect(widget().props.accessibilityLabel).toBe("Open audits: couldn't load. Tap to try again.");
    await fireEvent.press(screen.getByRole('button', { name: "Open audits: couldn't load. Tap to try again." }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows no progress bar and no unit for a card that failed', async () => {
    await renderThemed(<Widget icon="hk" label="Housekeeping" state="error" progress={0.5} unit="%" />);
    expect(screen.queryByTestId('widget-bar')).toBeNull();
    expect(screen.queryByText('%')).toBeNull();
  });
});

describe.each(SCHEMES)('Widget, proposed, in %s', (scheme, colors) => {
  it('is a quieter dashed card: no fill, a 112 pt minimum, 12 pt of padding and smaller numbers', async () => {
    await renderThemed(<Widget icon="plane" label="Departures" value={9} caption="leaving today" proposed />, { scheme });
    await advance(600);
    const style = flat(widget().props.style);
    expect(style).toMatchObject({ minHeight: 112, padding: 12, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 18 });
    expect(style.backgroundColor).toBeUndefined();
    expect(style.shadowOpacity).toBeUndefined();
    expect(String(style.borderColor)).toMatch(/^rgba\(\d+,\d+,\d+,0\.34\)$/);
    expect(flat(screen.getByText('9').props.style).fontSize).toBe(30);
  });

  it('draws the quiet icon with a ring instead of a fill, and keeps the warm square when it needs a look', async () => {
    await renderThemed(<Widget icon="plane" label="Departures" value={9} proposed />, { scheme });
    let square = within(widget()).getByTestId('icon-plane', hidden).parent!;
    expect(flat(square.props.style)).toMatchObject({ backgroundColor: 'transparent', borderWidth: 1 });
    await screen.unmount();
    await renderThemed(<Widget icon="book" label="Ledger alerts" value={5} proposed attention />, { scheme });
    square = within(widget()).getByTestId('icon-book', hidden).parent!;
    expect(flat(square.props.style)).toMatchObject({ backgroundColor: colors.sand });
    expect(flat(square.props.style).borderWidth).toBeUndefined();
  });

  it('shrinks its text numerals and unit too', async () => {
    await renderThemed(<Widget icon="bed" label="My room" value="B-214" unit="x" proposed />, { scheme });
    expect(flat(screen.getByText('B-214').props.style).fontSize).toBe(24);
    expect(flat(screen.getByText('x').props.style).fontSize).toBe(15);
  });

  it('is announced as proposed, in front of everything else', async () => {
    await renderThemed(<Widget icon="plane" label="Departures" value={9} caption="leaving today" proposed opens="Today's departures" onPress={() => undefined} />, { scheme });
    expect(widget().props.accessibilityLabel).toBe("Proposed, not on the web today. Departures: 9, leaving today. Opens Today's departures.");
  });
});

describe('Widget for screen readers and touch', () => {
  it('is one button whose label reads the name, the value, the caption and where it opens', async () => {
    const onPress = jest.fn();
    await renderThemed(<Widget icon="exit" label="Exit passes" value={14} caption="waiting for you" opens="Exit passes" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Exit passes: 14, waiting for you. Opens Exit passes.' });
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('says the final value at once, not the digits mid-count', async () => {
    await renderThemed(<Widget icon="exit" label="Exit passes" value={268} caption="active staff" opens="Employees" onPress={() => undefined} />);
    await advance(100);
    expect(widget().props.accessibilityLabel).toBe('Exit passes: 268, active staff. Opens Employees.');
  });

  it('says a percentage as a percentage, and takes its own spoken value', async () => {
    await renderThemed(<Widget icon="hk" label="Housekeeping" value={61} unit="%" caption="38 of 62 villas done" opens="Housekeeping" onPress={() => undefined} />);
    expect(widget().props.accessibilityLabel).toBe('Housekeeping: 61 percent, 38 of 62 villas done. Opens Housekeeping.');
    await screen.unmount();
    await renderThemed(<Widget icon="book" label="City ledger" value={5120} formatValue={(n) => `$${formatCount(n / 100, 2)}`} spokenValue="51 dollars 20 cents" onPress={() => undefined} />);
    expect(widget().props.accessibilityLabel).toBe('City ledger: 51 dollars 20 cents.');
  });

  it('takes a label of its own', async () => {
    await renderThemed(<Widget icon="exit" label="Exit passes" value={14} accessibilityLabel="Fourteen exit passes" onPress={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Fourteen exit passes' })).toBeTruthy();
  });

  it('is not a button without a press, and still reads as one sentence', async () => {
    await renderThemed(<Widget icon="exit" label="Exit passes" value={14} caption="waiting for you" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(widget().props).toMatchObject({ accessible: true, accessibilityRole: 'text', accessibilityLabel: 'Exit passes: 14, waiting for you.' });
  });

  it('presses to the card\'s pressed colour, and to a soft white when it is proposed', async () => {
    await renderThemed(<Widget icon="exit" label="Exit passes" value={14} onPress={() => undefined} />);
    expect(flat(widget().props.style).backgroundColor).toBe('#FFFFFF');
    await fireEvent(widget(), 'pressIn');
    expect(flat(widget().props.style).backgroundColor).toBe('#FBFCFD');
    await fireEvent(widget(), 'pressOut');
    expect(flat(widget().props.style).backgroundColor).toBe('#FFFFFF');
    await screen.unmount();
    await renderThemed(<Widget icon="exit" label="Exit passes" value={14} proposed onPress={() => undefined} />);
    await fireEvent(widget(), 'pressIn');
    expect(flat(widget().props.style).backgroundColor).toBe('rgba(255,255,255,0.72)');
  });
});

describe('WidgetGrid', () => {
  const cards = [1, 2, 3].map((n) => <Widget key={n} icon="exit" label={`Card ${n}`} value={n} />);
  /** The phone's text size setting: the window's font scale (Jest's own default is 2). */
  const textSize = (fontScale: number) =>
    jest.spyOn(Dimensions, 'get').mockImplementation(() => ({ width: 393, height: 852, scale: 3, fontScale }));
  beforeEach(() => {
    textSize(1);
  });

  it('lays cards out in two columns with 10 pt between them', async () => {
    await renderThemed(<WidgetGrid>{cards}</WidgetGrid>);
    const grid = screen.getByTestId('widget-grid');
    expect(flat(grid.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 });
    const cells = grid.children as unknown as { props: { style: object } }[];
    expect(cells).toHaveLength(3);
    for (const cell of cells) expect(flat(cell.props.style)).toMatchObject({ width: '50%', paddingHorizontal: 5, paddingBottom: 10 });
  });

  it('takes another number of columns and gap', async () => {
    await renderThemed(<WidgetGrid columns={3} gap={8}>{cards}</WidgetGrid>);
    const grid = screen.getByTestId('widget-grid');
    expect(flat(grid.props.style).marginHorizontal).toBe(-4);
    expect(flat((grid.children[0] as unknown as { props: { style: object } }).props.style).width).toBe(`${100 / 3}%`);
  });

  it('falls to one column at the largest text sizes', async () => {
    textSize(WIDGET_ONE_COLUMN_FROM);
    await renderThemed(<WidgetGrid>{cards}</WidgetGrid>);
    const grid = screen.getByTestId('widget-grid');
    for (const cell of grid.children as unknown as { props: { style: object } }[]) expect(flat(cell.props.style).width).toBe('100%');
  });

  it('keeps two columns just below that size', async () => {
    textSize(1.29);
    await renderThemed(<WidgetGrid>{cards}</WidgetGrid>);
    expect(flat((screen.getByTestId('widget-grid').children[0] as unknown as { props: { style: object } }).props.style).width).toBe('50%');
  });

  it('skips empty children', async () => {
    await renderThemed(
      <WidgetGrid>
        {cards}
        {false}
        {null}
      </WidgetGrid>,
    );
    expect(screen.getByTestId('widget-grid').children).toHaveLength(3);
  });
});
