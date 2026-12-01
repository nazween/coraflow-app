import { act, fireEvent, render, screen } from '@testing-library/react-native';

import * as controls from '../index';
import { stories } from '../stories';
import { SCHEMES, themed } from '@/ui/primitives/testing';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

describe('the controls gallery', () => {
  it('has a story for each control, with unique ids and titles', () => {
    expect(stories.map((story) => story.title)).toEqual([
      'GlassButton',
      'LinkButton',
      'Field',
      'TextArea',
      'Segmented',
      'Switch',
      'Chip and ChipGroup',
      'Checkbox and CheckRow',
      'Stepper',
      'SearchField',
      'PinPad and PinDots',
      'OtpBoxes',
    ]);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
    for (const story of stories) expect(story.id).toMatch(/^controls-[a-z-]+$/);
  });

  it('is exported from the folder index, with every control', () => {
    expect(controls.controlsStories).toBe(stories);
    expect(Object.keys(controls)).toEqual(
      expect.arrayContaining([
        'GlassButton',
        'LinkButton',
        'Field',
        'TextArea',
        'Segmented',
        'Switch',
        'Chip',
        'ChipGroup',
        'Checkbox',
        'CheckRow',
        'Stepper',
        'SearchField',
        'PinPad',
        'PinDots',
        'OtpBoxes',
      ]),
    );
  });

  describe.each(SCHEMES)('in %s', (scheme) => {
    it.each(stories.map((story) => [story.title, story] as const))('renders the %s story without warnings', async (_title, story) => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await render(themed(story.render(), { scheme }));
        await settle(500);
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });

    it('lets the PinPad story type digits into its dots', async () => {
      await render(themed(stories.find((s) => s.title === 'PinPad and PinDots')!.render(), { scheme }));
      expect(screen.getByRole('image', { name: 'PIN, 0 of 6 digits entered' })).toBeTruthy();
      await fireEvent.press(screen.getAllByRole('button', { name: '4' })[0]);
      await fireEvent.press(screen.getAllByRole('button', { name: '2' })[0]);
      expect(screen.getByRole('image', { name: 'PIN, 2 of 6 digits entered' })).toBeTruthy();
    });

    it('lets the Field story show an error for a short ID', async () => {
      await render(themed(stories.find((s) => s.title === 'Field')!.render(), { scheme }));
      await fireEvent.changeText(screen.getByLabelText('Employee ID'), '12');
      expect(screen.getByText('Enter the 4 digits after TEST.')).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText('Employee ID'), '0001');
      expect(screen.queryByText('Enter the 4 digits after TEST.')).toBeNull();
    });
  });
});
