import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { SCHEMES, themed } from '@/ui/primitives/testing';

import { signatureStories } from '..';
import { stories } from '../stories';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

describe('the signature gallery', () => {
  it('has a story for each piece, with unique ids and titles, and is exported from the folder index', () => {
    expect(stories.map((story) => story.title)).toEqual(['Sky', 'CountUp', 'Gauge', 'Widget', 'Tile', 'QuickActionTile']);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
    for (const story of stories) expect(story.id).toMatch(/^signature-[a-z-]+$/);
    expect(signatureStories).toBe(stories);
  });

  describe.each(SCHEMES)('in %s', (scheme) => {
    it.each(stories.map((story) => [story.title, story] as const))('renders the %s story without warnings', async (_title, story) => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await render(themed(story.render(), { scheme }));
        await advance(600);
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });
  });

  it('the Sky story has a control for choosing a sky, which the app itself does not have', async () => {
    await render(themed(stories[0].render()));
    expect(screen.getByRole('radio', { name: 'Clock' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Evening' }));
    expect(screen.getByText(/Good evening/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Morning' }));
    expect(screen.getByText(/Good morning/)).toBeTruthy();
  });

  it('the Tile story underlines what the search matches and drops the tiles that do not match', async () => {
    await render(themed(stories[4].render()));
    expect(screen.getAllByTestId('tile-match').length).toBeGreaterThan(0);
    await fireEvent.changeText(screen.getByPlaceholderText('Search apps'), 'zzz');
    expect(screen.queryByTestId('tile-match')).toBeNull();
    expect(screen.getByText('Nothing matches that')).toBeTruthy();
  });

  it('the Widget story presses its cards', async () => {
    await render(themed(stories[3].render()));
    await advance(600);
    expect(screen.getByText(/0 presses so far/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Exit passes: 14, waiting for you/ }));
    expect(screen.getByText(/1 presses so far/)).toBeTruthy();
  });

  it('the Gauge story moves the gauge with the amount', async () => {
    await render(themed(stories[2].render()));
    expect(screen.getByLabelText('40 percent of your 60 dollar limit used')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: '120%' }));
    expect(screen.getByLabelText('120 percent of your 60 dollar limit used')).toBeTruthy();
  });

  it('the QuickActionTile story shows the order and the last press', async () => {
    await render(themed(stories[5].render()));
    expect(screen.getByText('Order: wifi, exit, buggy, room')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Exit pass' }));
    expect(screen.getByText('Pressed exit')).toBeTruthy();
  });
});
