import { act, fireEvent, screen } from '@testing-library/react-native';

import { SCHEMES } from '@/ui/primitives/testing';
import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';

import * as kit from '../index';
import { stories } from '../stories';

beforeEach(() => jest.useFakeTimers({ now: Date.UTC(2026, 10, 22, 9, 5) }));
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.useRealTimers();
});

describe('the date and calendar gallery', () => {
  it('has a story for each piece, with unique ids, and is exported from the folder index', () => {
    expect(stories.map((story) => story.title)).toEqual(['MonthGrid', 'AgendaList', 'DateField', 'TimeField', 'DateTimeField']);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
    for (const story of stories) expect(story.id).toMatch(/^datetime-[a-z-]+$/);
    expect(kit.datetimeStories).toBe(stories);
  });

  describe.each(SCHEMES)('in %s', (scheme) => {
    it.each(stories.map((story) => [story.title, story] as const))('renders the %s story without warnings', async (_title, story) => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await renderWithHosts(story.render(), { scheme });
        await advance(500);
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });
  });

  it('lets the MonthGrid story choose a day', async () => {
    await renderWithHosts(stories[0].render());
    expect(screen.getByText('Chosen: Tuesday, 24 November 2026')).toBeTruthy();
    await fireEvent.press(screen.getAllByTestId('month-grid-day-2026-11-10')[0]);
    expect(screen.getByText('Chosen: Tuesday, 10 November 2026')).toBeTruthy();
  });

  it('lists the agenda story by day, with empty days saying so', async () => {
    await renderWithHosts(stories[1].render());
    expect(screen.getByText('Today, Sun 22 Nov')).toBeTruthy();
    expect(screen.getByText('Tomorrow, Mon 23 Nov')).toBeTruthy();
    expect(screen.getByText('Nothing planned')).toBeTruthy();
    expect(screen.getByText('Morning yoga')).toBeTruthy();
  });

  it('lets the DateField story open its sheet and pick a day', async () => {
    await renderWithHosts(stories[2].render());
    expect(screen.getByText('Start: Wed 25 Nov 2026')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Start date, Wed 25 Nov 2026' }));
    await advance(400);
    await fireEvent.press(screen.getByTestId('month-grid-day-2026-11-28'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(screen.getByText('Start: Sat 28 Nov 2026')).toBeTruthy();
  });

  it('lets the TimeField story open its sheet and take a time', async () => {
    await renderWithHosts(stories[3].render());
    await fireEvent.press(screen.getByRole('button', { name: 'Pick-up time, 07:30' }));
    await advance(400);
    expect(screen.getByTestId('time-field-preview').props.children).toBe('07:30');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(500);
  });

  it('lets the DateTimeField story open its sheet', async () => {
    await renderWithHosts(stories[4].render());
    await fireEvent.press(screen.getByRole('button', { name: 'Leaving, Mon 23 Nov 2026, 09:30' }));
    await advance(400);
    expect(screen.getByTestId('datetime-field-preview').props.children).toBe('Mon 23 Nov 2026, 09:30');
  });
});

describe('the folder index', () => {
  it('exports everything a module builds with', () => {
    expect(Object.keys(kit)).toEqual(
      expect.arrayContaining([
        // Maldives time
        'nowMvt',
        'todayYmd',
        'parseIso',
        'toIso',
        'ymd',
        'fromYmd',
        'addDays',
        'addMonths',
        'isSameDay',
        'startOfMonth',
        'monthMatrix',
        'formatDay',
        'formatLong',
        'formatTime',
        'formatRange',
        'durationLabel',
        // Components
        'MonthGrid',
        'AgendaList',
        'DateField',
        'TimeField',
        'DateTimeField',
        'PickerField',
        'TimeWheel',
        'datetimeStories',
      ]),
    );
  });
});
