import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { SCHEMES, themed } from '@/ui/primitives/testing';

import { feedbackStories } from '..';
import { stories } from '../stories';

describe('the feedback gallery', () => {
  it('has a story for each component, with unique ids, and is exported from the folder index', () => {
    expect(stories.map((story) => story.title)).toEqual([
      'Banner',
      'OfflineBanner',
      'Skeleton and SkeletonRow',
      'EmptyState',
      'ErrorState',
      'ForbiddenState',
      'ProgressBar and Spinner',
    ]);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
    for (const story of stories) expect(story.id).toMatch(/^feedback-[a-z-]+$/);
    expect(feedbackStories).toBe(stories);
  });

  describe.each(SCHEMES)('in %s', (scheme) => {
    it.each(stories.map((story) => [story.title, story] as const))('renders the %s story without warnings', async (_title, story) => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await render(themed(story.render(), { scheme }));
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });
  });

  it('the OfflineBanner story switches state from its buttons', async () => {
    await render(themed(stories[1].render()));
    expect(screen.getByText('Offline · 3 changes waiting')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'synced' }));
    expect(screen.getByText('Back online')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'online' }));
    await act(async () => {});
  });

  it('the ErrorState story shows Try again busy for a moment after it is pressed', async () => {
    jest.useFakeTimers();
    await render(themed(stories[4].render()));
    const first = screen.getAllByRole('button', { name: 'Try again' })[0];
    await fireEvent.press(first);
    expect(screen.getAllByRole('button', { name: 'Try again' })[0].props.accessibilityState).toMatchObject({ busy: true });
    await act(async () => {
      jest.advanceTimersByTime(1600);
    });
    expect(screen.getAllByRole('button', { name: 'Try again' })[0].props.accessibilityState).toMatchObject({ busy: false });
    jest.useRealTimers();
  });
});
