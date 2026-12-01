/**
 * The parts of the screen in both colour schemes (the mockup is light only; dark is the app's own): every colour comes from the
 * theme, so nothing is hardcoded; a mark is an icon and a word, never colour alone; no text row has a fixed height, so it grows with
 * the text size; and every control is at least 44 pt.
 */
import type { ReactElement } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { render, renderHook, screen, within } from '@testing-library/react-native';

import { Text, ThemeProvider } from '@/ui';
import { darkColors, lightColors } from '@/ui/theme';

import { CaptainRow } from '../components/CaptainRow';
import { RoomHero } from '../components/RoomHero';
import { RoomPhotos } from '../components/RoomPhotos';
import { RoommateRow } from '../components/RoommateRow';
import { MyRoomSkeleton } from '../components/MyRoomSkeleton';
import { RISE_DISTANCE, Rise } from '../components/Rise';
import { FLAGGED_ROOM, I_AM_CAPTAIN, MY_ROOM } from '../testing/model';
import { NOW, PHOTO_URLS } from '../testing/portal';

const SCHEMES = [
  ['light', lightColors],
  ['dark', darkColors],
] as const;

/** An element on screen, as the testing library sees it. */
type OnScreen = Parameters<typeof within>[0];

/** The one style of an element, as a plain object. */
function styleOf(element: OnScreen): Record<string, unknown> {
  return (StyleSheet.flatten(element.props.style as never) ?? {}) as Record<string, unknown>;
}

/**
 * The icons inside a mark. An icon is drawn with the test id "icon-<name>", hidden from screen readers because its word sits
 * next to it.
 */
function iconsOf(mark: OnScreen): string[] {
  return within(mark)
    .queryAllByTestId(/^icon-/, { includeHiddenElements: true })
    .map((icon) => String(icon.props.testID).replace(/^icon-/, ''));
}

function themed(scheme: 'light' | 'dark', ui: ReactElement) {
  return <ThemeProvider scheme={scheme}>{ui}</ThemeProvider>;
}

describe.each(SCHEMES)('the parts of My Room in %s', (scheme, colors) => {
  it('draw the room in the colours of the scheme, on the card surface', async () => {
    await render(themed(scheme, <RoomHero room={MY_ROOM} />));

    expect(styleOf(screen.getByTestId('my-room-label')).color).toBe(colors.lagoon);
    expect(styleOf(screen.getByTestId('my-room-share')).color).toBe(colors.muted);
    // The display face of the theme (the brand font, or the system font that stands in for it).
    expect(styleOf(screen.getByTestId('my-room-label')).fontFamily).toEqual(expect.any(String));
    const card = styleOf(screen.getByTestId('my-room-hero'));
    expect(card.backgroundColor).toBe(colors.card);
    expect(card.borderRadius).toBe(18);
    expect(screen.queryByTestId('my-room-flag')).toBeNull();
  });

  it('draw a flag as a word with its icon, in coral ink on the coral tint', async () => {
    await render(themed(scheme, <RoomHero room={FLAGGED_ROOM} />));

    const flag = screen.getByTestId('my-room-flag');
    expect(within(flag).getByText('Needs repair')).toBeTruthy();
    expect(iconsOf(flag)).toEqual(['alert']);
    expect(styleOf(flag).backgroundColor).toBe(colors.coralTint);
    // The flag is a stop of its own for a screen reader, next to the room's one line.
    expect(screen.getByLabelText('Room A-07, Block A, 3 share')).toBeTruthy();
    expect(screen.getByLabelText('Room flag: Needs repair')).toBeTruthy();
  });

  it('draw the captain badge as a word with its icon, on a row that grows', async () => {
    await render(themed(scheme, <CaptainRow captain={MY_ROOM.captain} now={NOW} />));

    const row = screen.getByTestId('my-room-captain');
    const badge = within(row).getByTestId('pill');
    expect(within(badge).getByText('Captain')).toBeTruthy();
    expect(iconsOf(badge)).toEqual(['trophy']);
    // A plain label, never a warning colour: in this design coral means "needs a look".
    expect(styleOf(badge).backgroundColor).toBe(colors.lagoonTint);
    const rowStyle = styleOf(row);
    expect(rowStyle.minHeight).toBeGreaterThanOrEqual(58);
    expect(rowStyle).not.toHaveProperty('height');
  });

  it('draw no captain block at all for a room without a captain', async () => {
    await render(themed(scheme, <CaptainRow captain={null} now={NOW} />));

    expect(screen.queryByTestId('my-room-captain')).toBeNull();
    expect(screen.queryByText('Captain')).toBeNull();
  });

  it('draw the You mark and the Captain mark on the person’s own row, each with its icon', async () => {
    await render(themed(scheme, <RoommateRow mate={I_AM_CAPTAIN.roommates[0]} index={0} />));

    const row = screen.getByTestId('my-room-mate-0');
    const pills = within(row).getAllByTestId('pill');
    expect(pills.map((pill) => within(pill).getByText(/^(You|Captain|External)$/).props.children)).toEqual(['You', 'Captain']);
    expect(pills.map(iconsOf)).toEqual([['me'], ['trophy']]);
    expect(pills.map((pill) => styleOf(pill).backgroundColor)).toEqual([colors.lagoonTint, colors.lagoonTint]);
    const rowStyle = styleOf(row);
    expect(rowStyle.minHeight).toBeGreaterThanOrEqual(58);
    expect(rowStyle).not.toHaveProperty('height');
    expect(within(row).getByText('Laundry')).toBeTruthy();
  });

  it('draw an external guest with the neutral mark, and no empty second line', async () => {
    await render(themed(scheme, <RoommateRow mate={MY_ROOM.roommates[2]} index={2} />));

    const badge = screen.getByTestId('pill');
    expect(within(badge).getByText('External')).toBeTruthy();
    expect(iconsOf(badge)).toEqual(['people']);
    expect(styleOf(badge).backgroundColor).toBe(colors.fill);
    expect(within(screen.getByTestId('my-room-mate-2')).queryByText('Laundry')).toBeNull();
  });

  it('draw every photo tile at least 44 pt, on the fill of the scheme while the picture loads', async () => {
    await render(themed(scheme, <RoomPhotos photos={MY_ROOM.photos} now={NOW} />));

    for (const id of ['my-room-photo-5', 'my-room-photo-4']) {
      const tile = styleOf(screen.getByTestId(id));
      expect(tile.width).toBeGreaterThanOrEqual(44);
      expect(tile.height).toBeGreaterThanOrEqual(44);
      expect(tile.backgroundColor).toBe(colors.fill);
    }
    expect(screen.getByTestId('my-room-photo-image-5').props.source).toEqual({ uri: PHOTO_URLS[0] });
    expect(screen.queryByTestId('my-room-viewer')).toBeNull();
  });

  it('say the skeleton is loading, and is busy', async () => {
    await render(themed(scheme, <MyRoomSkeleton />));

    expect(screen.getByTestId('my-room-skeleton').props.accessibilityLabel).toBe('Loading your room');
    expect(screen.getByTestId('my-room-skeleton').props.accessibilityState).toMatchObject({ busy: true });
  });
});

describe('a block of the room arriving (the mockup’s ".rise")', () => {
  /** The style the block starts with, under the phone setting given. */
  async function startingStyle(reduceMotion: boolean) {
    await render(
      <ThemeProvider scheme="light" reduceMotion={reduceMotion}>
        <Rise index={2} testID="rise-under-test">
          <Text>Room</Text>
        </Rise>
      </ThemeProvider>,
    );
    return styleOf(screen.getByTestId('rise-under-test'));
  }

  it('starts transparent, 14 pt lower, and fades in: the children are there from the first frame', async () => {
    const style = await startingStyle(false);

    expect(style.opacity).toBe(0);
    expect(style.transform).toEqual([{ translateY: RISE_DISTANCE }]);
    expect(screen.getByText('Room')).toBeTruthy();
  });

  it('keeps the fade and drops the travel under Reduce Motion', async () => {
    const style = await startingStyle(true);

    expect(style.opacity).toBe(0);
    expect(style.transform).toEqual([{ translateY: 0 }]);
  });
});

describe('what a screen reader hears once', () => {
  it('the caption under a photo tile is drawn for the eye only: the tile’s label already says the day and the expiry', async () => {
    await render(themed('light', <RoomPhotos photos={MY_ROOM.photos} now={NOW} />));

    const caption = screen.getByText('23 Nov · 5 days left', { includeHiddenElements: true });
    expect(caption.props).toMatchObject({
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    });
    expect(screen.queryByText('23 Nov · 5 days left')).toBeNull();
    expect(screen.getByRole('imagebutton', { name: 'Photo 1 of 2, 23 Nov, 5 days left, opens full screen' })).toBeTruthy();
  });
});

describe('the marks of a roommate', () => {
  it('can wrap under one another inside a share of the window, so a large text size leaves the name its room', async () => {
    const { result } = await renderHook(() => useWindowDimensions());
    await render(themed('light', <RoommateRow mate={I_AM_CAPTAIN.roommates[0]} index={0} />));

    const marks = styleOf(screen.getByTestId('my-room-mate-0-marks'));
    expect(marks.flexWrap).toBe('wrap');
    expect(marks.justifyContent).toBe('flex-end');
    // The kit's Row keeps its trailing part as wide as its content and never squeezes it, so the wrap needs this bound.
    expect(marks.maxWidth).toBeGreaterThan(0);
    expect(marks.maxWidth).toBeLessThanOrEqual(result.current.width / 2);
  });
});
