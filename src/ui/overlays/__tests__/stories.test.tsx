import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { SCHEMES } from '@/ui/primitives/testing';

import { overlayStories } from '..';
import { stories } from '../stories';
import { sheetStore } from '../overlayStore';
import { toastStore } from '../toast';
import { advance, renderWithHosts, resetAllOverlays, withHosts } from '../testing';

afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.useRealTimers();
});

describe('the overlays gallery', () => {
  it('has a story for each overlay, with unique ids, and is exported from the folder index', () => {
    expect(stories.map((story) => story.title)).toEqual(['Sheet', 'ActionSheet and confirm', 'Toast', 'FloatingActionBar', 'TabBar']);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
    for (const story of stories) expect(story.id).toMatch(/^overlays-[a-z-]+$/);
    expect(overlayStories).toBe(stories);
  });

  describe.each(SCHEMES)('in %s', (scheme) => {
    it.each(stories.map((story) => [story.title, story] as const))('renders the %s story without warnings', async (_title, story) => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await renderWithHosts(story.render(), { scheme });
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });
  });

  it('the Sheet story opens a sheet from its button', async () => {
    jest.useFakeTimers();
    await renderWithHosts(stories[0].render());
    await fireEvent.press(screen.getByRole('button', { name: 'Open a sheet' }));
    expect(screen.getByText('Reject this exit pass?')).toBeTruthy();
    expect(sheetStore.get().entry).not.toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(500);
    expect(sheetStore.get().entry).toBeNull();
  });

  it('the Sheet story can open a sheet that cannot be closed, from code', async () => {
    jest.useFakeTimers();
    await renderWithHosts(stories[0].render());
    await fireEvent.press(screen.getByRole('button', { name: 'Open one that must be finished' }));
    expect(screen.getByText('Set a new PIN')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    // The content can still finish it.
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(sheetStore.get().entry).toBeNull();
  });

  it('the ActionSheet story asks and records the answer', async () => {
    jest.useFakeTimers();
    await renderWithHosts(stories[1].render());
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Sign out' }).at(-1)!);
    await advance(500);
    expect(screen.getByText('Signed out (pretend)')).toBeTruthy();
  });

  it('the Toast story shows a toast and an Undo toast', async () => {
    jest.useFakeTimers();
    await renderWithHosts(stories[2].render());
    await fireEvent.press(screen.getByRole('button', { name: 'Saved' }));
    expect(toastStore.get().current?.message).toBe('Saved');
    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    expect(toastStore.get().current?.action?.label).toBe('Undo');
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Undone: nothing was sent')).toBeTruthy();
  });

  it('the TabBar story moves the lens to the tab that is pressed', async () => {
    await render(withHosts(stories[4].render()));
    await fireEvent.press(screen.getByRole('tab', { name: 'Apps' }));
    expect(screen.getByText('Went to apps')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Apps' }));
    expect(screen.getByText('Scroll apps to top')).toBeTruthy();
  });
});
