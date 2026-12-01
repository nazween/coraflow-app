import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { BackHandler } from 'react-native';

import { SheetHost } from '@/ui';
import { controlsStories } from '@/ui/controls';
import { displayStories } from '@/ui/display';
import { feedbackStories } from '@/ui/feedback';
import { layoutStories } from '@/ui/layout';
import { overlayStories } from '@/ui/overlays';
import { hostsStore } from '@/ui/overlays/overlayStore';
import { resetAllOverlays } from '@/ui/overlays/testing';
import { stories as primitivesStories } from '@/ui/primitives/stories';
import { flat } from '@/ui/primitives/testing';
import { signatureStories } from '@/ui/signature';
import { darkColors, lightColors } from '@/ui/theme';

import { GALLERY_GROUPS, GalleryScreen, findStory } from '..';

const ALL_STORIES = GALLERY_GROUPS.flatMap((group) => group.stories);

// Count-ups and loops run on the fake clock, which nothing advances here, so no frame lands after a test has ended.
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('the gallery\'s stories', () => {
  it('lists every stories array of src/ui, one group for each folder', () => {
    expect(GALLERY_GROUPS.map((group) => group.id)).toEqual(['primitives', 'layout', 'display', 'controls', 'overlays', 'feedback', 'signature']);
    expect(GALLERY_GROUPS.map((group) => group.title)).toEqual(['Primitives', 'Layout', 'Display', 'Controls', 'Overlays', 'Feedback', 'Signature']);
    expect(GALLERY_GROUPS.map((group) => group.stories)).toEqual([
      primitivesStories,
      layoutStories,
      displayStories,
      controlsStories,
      overlayStories,
      feedbackStories,
      signatureStories,
    ]);
    for (const group of GALLERY_GROUPS) expect(group.stories.length).toBeGreaterThan(0);
  });

  it('has a unique id for every story, which starts with its folder\'s name', () => {
    expect(new Set(ALL_STORIES.map((story) => story.id)).size).toBe(ALL_STORIES.length);
    for (const group of GALLERY_GROUPS) {
      for (const story of group.stories) expect(story.id.startsWith(`${group.id}-`)).toBe(true);
    }
  });

  it('finds a story by its id', () => {
    expect(findStory('signature-sky')?.title).toBe('Sky');
    expect(findStory('controls-switch')).toBeDefined();
    expect(findStory('nope')).toBeUndefined();
    expect(findStory(undefined)).toBeUndefined();
  });
});

describe('the list', () => {
  it('shows a section for each folder and a row for each story, under a large "Gallery" title', async () => {
    await render(<GalleryScreen />);
    expect(screen.getAllByText('Gallery').length).toBeGreaterThan(0);
    expect(screen.getByText(`${ALL_STORIES.length} pieces, in light and dark`)).toBeTruthy();
    for (const group of GALLERY_GROUPS) {
      expect(screen.getByText(group.title)).toBeTruthy();
      for (const story of group.stories) expect(screen.getByTestId(`gallery-row-${story.id}`)).toBeTruthy();
    }
    expect(screen.getByTestId('gallery-list')).toBeTruthy();
    expect(screen.queryByTestId('gallery-story')).toBeNull();
  });

  it('opens a story from its row and comes back with the Back button', async () => {
    await render(<GalleryScreen />);
    await fireEvent.press(screen.getByTestId('gallery-row-signature-gauge'));
    expect(screen.getByTestId('gallery-story')).toBeTruthy();
    expect(screen.queryByTestId('gallery-list')).toBeNull();
    expect(screen.getByLabelText('40 percent of your 60 dollar limit used')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to the gallery' }));
    expect(screen.getByTestId('gallery-list')).toBeTruthy();
    expect(screen.queryByTestId('gallery-story')).toBeNull();
  });

  it('opens a story at once when it is given its id, and the list when the id is not one', async () => {
    await render(<GalleryScreen storyId="signature-tile" />);
    expect(screen.getByPlaceholderText('Search apps')).toBeTruthy();
    await screen.unmount();
    await render(<GalleryScreen storyId="nope" />);
    expect(screen.getByTestId('gallery-list')).toBeTruthy();
  });

  it('has a Close button only when it is given something to do with it', async () => {
    const onClose = jest.fn();
    await render(<GalleryScreen />);
    expect(screen.queryByRole('button', { name: 'Close the gallery' })).toBeNull();
    await screen.unmount();
    await render(<GalleryScreen onClose={onClose} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close the gallery' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the Android back button', () => {
  it('goes back to the list from a story, and is left alone on the list', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    try {
      await render(<GalleryScreen />);
      expect(add.mock.calls.some(([event]) => event === 'hardwareBackPress')).toBe(false);
      await fireEvent.press(screen.getByTestId('gallery-row-primitives-text'));
      const press = () => {
        const calls = add.mock.calls.filter(([event]) => event === 'hardwareBackPress');
        return (calls[calls.length - 1][1] as () => boolean)();
      };
      let handled = false;
      await act(async () => {
        handled = press();
      });
      expect(handled).toBe(true);
      expect(screen.getByTestId('gallery-list')).toBeTruthy();
    } finally {
      add.mockRestore();
    }
  });
});

describe('light and dark', () => {
  const background = () => flat(screen.getByTestId('gallery').props.style).backgroundColor;

  it('follows the system by default and can be set to light or dark on the screen, from the list or a story', async () => {
    await render(<GalleryScreen />);
    expect(background()).toBe(lightColors.bg);
    expect(screen.getByRole('radio', { name: 'System' }).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
    expect(background()).toBe(darkColors.bg);
    await fireEvent.press(screen.getByTestId('gallery-row-primitives-text'));
    expect(background()).toBe(darkColors.bg);
    expect(screen.getByRole('radio', { name: 'Dark' }).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('radio', { name: 'Light' }));
    expect(background()).toBe(lightColors.bg);
  });

  it('starts in the appearance it is given', async () => {
    await render(<GalleryScreen appearance="dark" />);
    expect(background()).toBe(darkColors.bg);
  });

  describe.each([['light'], ['dark']] as const)('in %s', (appearance) => {
    it.each(ALL_STORIES.map((story) => [story.id, story] as const))('renders %s without warnings', async (id) => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await render(<GalleryScreen appearance={appearance} storyId={id} />);
        expect(screen.getByTestId('gallery-story-body')).toBeTruthy();
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });
  });
});

describe('the sheet and toast hosts', () => {
  // Forget the sheets, toasts and hosts of the test before.
  afterEach(async () => {
    await screen.unmount();
    await act(async () => {
      resetAllOverlays();
    });
  });

  it('brings its own, so the overlay stories open real sheets', async () => {
    await render(<GalleryScreen storyId="overlays-sheet" />);
    expect(hostsStore.get().sheetHosts).toBe(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Open a sheet' }));
    expect(screen.getByText('Reject this exit pass?')).toBeTruthy();
  });

  it('leaves the app\'s own host alone when the shell mounted one before the gallery opened', async () => {
    await render(<SheetHost />);
    expect(hostsStore.get().sheetHosts).toBe(1);
    await render(<GalleryScreen storyId="overlays-sheet" />);
    expect(hostsStore.get().sheetHosts).toBe(1);
  });
});
