/**
 * The guest-mentions leaderboard card (X-APP-06): the header, the ranked rows with their bars, the top ten and "Show all", the
 * words a screen reader hears, both colour schemes, and the plain text card an entry without details keeps.
 */
import { StyleSheet } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { renderWithApp } from '@/testing';
import { SCHEMES, renderThemed } from '@/ui/primitives/testing';

import { FeedCard } from '../components/FeedCard';
import { MentionsCard } from '../components/MentionsCard';
import { mentionsColors } from '../components/mentionsTheme';
import type { CardExtras } from '../components/types';
import { barFraction, barOpacity, leaderCount, rowLabel } from '../cardText';
import manifest from '../module';
import { isMentionsDetails } from '../schemas';
import type { FeedItem, FeedMentionsDetails } from '../types';
import { FEED_CAPS, leader, mentionsCard, mentionsDetails } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

const HIDDEN = { includeHiddenElements: true } as const;
const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;
const ID = 'feed-card-post_1';

async function show(item: FeedItem, extras: CardExtras & { onToggleHeart?: jest.Mock } = {}) {
  const { onToggleHeart = jest.fn(), ...rest } = extras;
  const app = await renderWithApp(<FeedCard item={item} onToggleHeart={onToggleHeart} {...rest} />, {
    session: 'employee',
    caps: FEED_CAPS,
    manifests: [manifest, fakeManifest('trip'), fakeManifest('event'), fakeManifest('activity')],
  });
  return { app, onToggleHeart };
}

const rowIds = () =>
  screen
    .getAllByTestId(/^feed-card-post_1-row-\d+$/, HIDDEN)
    .map((row) => Number(String(row.props.testID).split('-').pop()));

describe('the header', () => {
  it('shows a "Guest mentions" chip with a trophy, the title, the period and the totals', async () => {
    await show(mentionsCard(1, 12));

    const chip = screen.getByTestId(`${ID}-chip`, HIDDEN);
    expect(within(chip).getByText('Guest mentions', HIDDEN)).toBeTruthy();
    expect(within(chip).getByTestId('icon-trophy', HIDDEN)).toBeTruthy();

    expect(screen.getByText('Top-rated Freedom Fighters')).toBeTruthy();
    expect(screen.getByTestId(`${ID}-period`)).toHaveTextContent('21 Oct – 20 Nov 2026');
    const details = mentionsCard(1, 12).details as FeedMentionsDetails;
    const total = screen.getByTestId(`${ID}-total`);
    expect(within(total).getByText(String(details.total))).toBeTruthy();
    expect(within(total).getByText('mentions')).toBeTruthy();
    const people = screen.getByTestId(`${ID}-people`);
    expect(within(people).getByText('12')).toBeTruthy();
    expect(within(people).getByText('people')).toBeTruthy();
  });

  it('leaves out the period when the server sent none, and says "1 person" for one', async () => {
    await show(mentionsCard(1, 1, { details: mentionsDetails(1, { period_label: null }) }));
    expect(screen.queryByTestId(`${ID}-period`)).toBeNull();
    const people = screen.getByTestId(`${ID}-people`);
    expect(within(people).getByText('1')).toBeTruthy();
    expect(within(people).getByText('person')).toBeTruthy();
  });

  it('is one header for a screen reader: the title, the period and the totals in one sentence', async () => {
    await show(mentionsCard(1, 3));
    const header = screen.getByTestId(`${ID}-summary`);
    expect(header).toHaveProp('accessibilityRole', 'header');
    expect(header.props.accessibilityLabel).toMatch(/^Guest mentions, Top-rated Freedom Fighters, 21 Oct – 20 Nov 2026, \d+ mentions from 3 people$/);
    // The chip says the same words, so it is skipped.
    expect(screen.getByTestId(`${ID}-chip`, HIDDEN)).toHaveProp('accessibilityElementsHidden', true);
  });

  it('shows the Pinned pill and the time when the entry has them', async () => {
    await show(mentionsCard(1, 3, { is_pinned: true, published_at: new Date(Date.now() - 50 * 60_000).toISOString() }));
    expect(within(screen.getByTestId(`${ID}-pinned`)).getByText('Pinned')).toBeTruthy();
    expect(screen.getByTestId(`${ID}-time`)).toHaveTextContent('50 min ago');
  });
});

describe('the ranked rows', () => {
  it('lists the rows in the order the server sent, each with its place, name, department and count', async () => {
    const rows = [leader(1, 11, { name: 'Test Person 01', department: 'Spa' }), leader(2, 9, { name: 'Test Person 02', department: 'Front Office' }), leader(3, 4, { name: 'Test Person 03', department: null })];
    await show(mentionsCard(1, rows));

    expect(rowIds()).toEqual([1, 2, 3]);
    const first = screen.getByTestId(`${ID}-row-1`);
    expect(within(first).getByText('Test Person 01')).toBeTruthy();
    expect(within(first).getByText('Spa')).toBeTruthy();
    expect(within(screen.getByTestId(`${ID}-row-1-count`)).getByText('11')).toBeTruthy();
    expect(within(screen.getByTestId(`${ID}-row-2`)).getByText('Front Office')).toBeTruthy();
    // A person with no department has no chip.
    expect(screen.queryByTestId(`${ID}-row-3-department`)).toBeNull();
  });

  it('keeps a row in the sent order even when counts tie or the list is not sorted', async () => {
    await show(mentionsCard(1, [leader(1, 3), leader(2, 7), leader(3, 7)]));
    expect(rowIds()).toEqual([1, 2, 3]);
    expect(within(screen.getByTestId(`${ID}-row-2`)).getByText('Test Person 02')).toBeTruthy();
  });

  it('gives gold, silver and bronze to the first three places and a plain number to the others, with the number on every one', async () => {
    await show(mentionsCard(1, 5));
    for (const rank of [1, 2, 3]) {
      expect(screen.getByTestId(`${ID}-row-${rank}-rank`, HIDDEN)).toBeTruthy();
      expect(screen.getByTestId(`${ID}-row-${rank}-rank-number`, HIDDEN)).toHaveTextContent(String(rank));
    }
    for (const rank of [4, 5]) {
      expect(screen.queryByTestId(`${ID}-row-${rank}-rank-number`, HIDDEN)).toBeNull();
      expect(screen.getByTestId(`${ID}-row-${rank}-rank`, HIDDEN)).toHaveTextContent(String(rank));
    }
  });

  it('draws a bar as long as the count is against the leader, and fades the bars down the ranks', async () => {
    const rows = [leader(1, 10), leader(2, 5), leader(3, 4), leader(4, 1), leader(5, 0)];
    await show(mentionsCard(1, rows));

    const widths = [1, 2, 3, 4, 5].map((rank) => flat(screen.getByTestId(`${ID}-row-${rank}-bar`, HIDDEN).props.style).width);
    expect(widths).toEqual(['100%', '50%', '40%', '10%', '0%']);
    expect(widths).toEqual(rows.map((row) => `${barFraction(row.count, leaderCount(rows)) * 100}%`));

    const strengths = [1, 2, 3, 4, 5].map((rank) => flat(screen.getByTestId(`${ID}-row-${rank}-bar`, HIDDEN).props.style).opacity as number);
    expect(strengths[0]).toBe(1);
    for (let index = 1; index < strengths.length; index += 1) expect(strengths[index]).toBeLessThan(strengths[index - 1]);
    expect(strengths).toEqual(rows.map((_, index) => barOpacity(index, rows.length)));
  });

  it('measures every bar against the leader even when the leader is not first', async () => {
    await show(mentionsCard(1, [leader(1, 4), leader(2, 8)]));
    expect(flat(screen.getByTestId(`${ID}-row-1-bar`, HIDDEN).props.style).width).toBe('50%');
    expect(flat(screen.getByTestId(`${ID}-row-2-bar`, HIDDEN).props.style).width).toBe('100%');
  });

  it("uses a person's photo when there is one, and initials when there is not", async () => {
    await show(mentionsCard(1, [leader(1, 3, { name: 'Test Person 01', avatar_url: 'https://example.test/p1.jpg' }), leader(2, 2, { name: 'Test Person 02' })]));
    expect(within(screen.getByTestId(`${ID}-row-1-photo`, HIDDEN)).getByTestId('mock-image', HIDDEN)).toBeTruthy();
    expect(within(screen.getByTestId(`${ID}-row-1-photo`, HIDDEN)).queryByText('T0', HIDDEN)).toBeNull();
    expect(within(screen.getByTestId(`${ID}-row-2-photo`, HIDDEN)).getByText('T0', HIDDEN)).toBeTruthy();
  });

  it('says each row as one sentence to a screen reader', async () => {
    const rows = [leader(1, 11, { name: 'Test Person 01', department: 'Spa' }), leader(2, 1, { name: 'Test Person 02', department: null })];
    await show(mentionsCard(1, rows));
    expect(screen.getByTestId(`${ID}-row-1`)).toHaveProp('accessibilityLabel', 'Rank 1, Test Person 01, Spa, 11 mentions');
    expect(screen.getByTestId(`${ID}-row-2`)).toHaveProp('accessibilityLabel', 'Rank 2, Test Person 02, 1 mention');
    expect(screen.getByTestId(`${ID}-row-1`)).toHaveProp('accessible', true);
    expect(rowLabel(rows[0])).toBe('Rank 1, Test Person 01, Spa, 11 mentions');
    // The photo is decoration: the row speaks for it.
    expect(screen.getByTestId(`${ID}-row-1-photo`, HIDDEN)).toHaveProp('accessibilityElementsHidden', true);
  });
});

describe('the top ten and "Show all"', () => {
  it('shows ten rows and "Show all 14" when there are more', async () => {
    await show(mentionsCard(1, 14));
    expect(rowIds()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(screen.getByRole('button', { name: 'Show all 14' })).toBeTruthy();
    expect(screen.getByText('Show all 14')).toBeTruthy();
  });

  it('opens every row on "Show all", and shuts back to ten on "Show top 10"', async () => {
    await show(mentionsCard(1, 14));
    const toggle = screen.getByRole('button', { name: 'Show all 14' });
    expect(toggle).toHaveProp('accessibilityState', expect.objectContaining({ expanded: false }));

    await fireEvent.press(toggle);
    expect(rowIds()).toEqual(Array.from({ length: 14 }, (_, index) => index + 1));
    const open = screen.getByRole('button', { name: 'Show top 10' });
    expect(open).toHaveProp('accessibilityState', expect.objectContaining({ expanded: true }));
    expect(screen.queryByText('Show all 14')).toBeNull();

    await fireEvent.press(open);
    expect(rowIds()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(screen.getByRole('button', { name: 'Show all 14' })).toBeTruthy();
  });

  it('keeps the bars of the first ten the same when the rest open', async () => {
    await show(mentionsCard(1, 14));
    const before = flat(screen.getByTestId(`${ID}-row-10-bar`, HIDDEN).props.style);
    await fireEvent.press(screen.getByRole('button', { name: 'Show all 14' }));
    expect(flat(screen.getByTestId(`${ID}-row-10-bar`, HIDDEN).props.style)).toMatchObject({ width: before.width });
    expect(flat(screen.getByTestId(`${ID}-row-14-bar`, HIDDEN).props.style).width).toBe(`${(1 / 11) * 100}%`);
  });

  it('has no toggle with ten rows or fewer', async () => {
    await show(mentionsCard(1, 10));
    expect(rowIds()).toHaveLength(10);
    expect(screen.queryByTestId(`${ID}-toggle`)).toBeNull();
    expect(screen.queryByText(/^Show all/)).toBeNull();
  });

  it('is a 44 pt target', async () => {
    await show(mentionsCard(1, 14));
    expect(flat(screen.getByTestId(`${ID}-toggle`).props.style)).toMatchObject({ minHeight: 44 });
  });

  it('works the same under Reduce Motion: the rows open and shut, with nothing animating in', async () => {
    await renderThemed(<MentionsCard item={mentionsCard(1, 14)} details={mentionsDetails(14)} onToggleHeart={jest.fn()} />, { reduceMotion: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Show all 14' }));
    expect(screen.getByTestId(`${ID}-row-14`, HIDDEN)).toBeTruthy();
    expect(screen.getByTestId(`${ID}-row-14-bar`, HIDDEN).props.entering).toBeUndefined();
    await fireEvent.press(screen.getByRole('button', { name: 'Show top 10' }));
    expect(screen.queryByTestId(`${ID}-row-14`, HIDDEN)).toBeNull();
  });

  it('lets the bars come in when motion is on', async () => {
    await renderThemed(<MentionsCard item={mentionsCard(1, 3)} details={mentionsDetails(3)} onToggleHeart={jest.fn()} />, { reduceMotion: false });
    expect(screen.getByTestId(`${ID}-row-1-bar`, HIDDEN).props.entering).toBeDefined();
  });
});

describe('the heart, the menu and the hearts of others', () => {
  it('keeps the heart, and gives its press to the screen', async () => {
    const item = mentionsCard(1, 3, { reactions: { enabled: true, count: 2, reacted: false } });
    const { onToggleHeart } = await show(item);
    expect(screen.getByTestId(`${ID}-heart-count`, HIDDEN)).toHaveTextContent('2');
    await fireEvent.press(screen.getByTestId(`${ID}-heart`));
    expect(onToggleHeart).toHaveBeenCalledWith(item);
  });

  it('draws no heart when hearts are off', async () => {
    await show(mentionsCard(1, 3, { reactions: { enabled: false, count: 0, reacted: false } }));
    expect(screen.queryByTestId(`${ID}-heart`)).toBeNull();
  });

  it('makes the heart count a button when the screen can show who gave a heart', async () => {
    const item = mentionsCard(1, 3, { reactions: { enabled: true, count: 3, reacted: true } });
    const onShowReactors = jest.fn();
    await show(item, { onShowReactors });
    await fireEvent.press(screen.getByTestId(`${ID}-heart-count`));
    expect(onShowReactors).toHaveBeenCalledWith(item);
  });

  it('keeps the "Post options" button in the header when the screen gives a menu', async () => {
    const item = mentionsCard(1, 3);
    const onMenu = jest.fn();
    await show(item, { onMenu });
    await fireEvent.press(screen.getByLabelText('Post options'));
    expect(onMenu).toHaveBeenCalledWith(item);
  });

  it('has no menu button without a menu', async () => {
    await show(mentionsCard(1, 3));
    expect(screen.queryByLabelText('Post options')).toBeNull();
  });
});

describe.each(SCHEMES)('the colours, in the %s scheme', (scheme, colors) => {
  it('draws the header, the bars and the count chips in the scheme’s emerald, and the card in the scheme’s surface', async () => {
    const emerald = mentionsColors[scheme];
    await renderThemed(<MentionsCard item={mentionsCard(1, 4, { is_pinned: true })} details={mentionsDetails(4)} onToggleHeart={jest.fn()} />, { scheme });

    expect(screen.getByTestId(`${ID}-header`, HIDDEN)).toHaveProp('colors', [emerald.headerFrom, emerald.headerTo]);
    expect(flat(screen.getByTestId(`${ID}-row-1-bar`, HIDDEN).props.style).backgroundColor).toBe(emerald.bar);
    expect(flat(screen.getByTestId(`${ID}-row-1-track`, HIDDEN).props.style).backgroundColor).toBe(emerald.track);
    expect(flat(screen.getByTestId(`${ID}-row-1-count`, HIDDEN).props.style).backgroundColor).toBe(emerald.tint);
    expect(flat(screen.getByTestId(ID, HIDDEN).props.style).backgroundColor).toBe(colors.card);
    // The Pinned pill sits on the gradient on a capsule of the card colour, so its ink holds 4.5:1 in both schemes.
    expect(flat(screen.getByTestId(`${ID}-pinned`).props.style).backgroundColor).toBe(colors.card);
  });
});

describe('an entry without usable details', () => {
  it('keeps the plain text card: the pill, the author and the words', async () => {
    const item = mentionsCard(1, 5);
    delete item.details;
    await show(item);
    expect(screen.getByText('Guest mention')).toBeTruthy();
    expect(screen.getByText('Top-rated Freedom Fighters: the list as text.')).toBeTruthy();
    expect(screen.getByText('Test Poster 01')).toBeTruthy();
    expect(screen.queryByTestId(`${ID}-row-1`, HIDDEN)).toBeNull();
    expect(screen.queryByTestId(`${ID}-chip`, HIDDEN)).toBeNull();
  });

  it('does not draw a leaderboard for any other type that happens to carry one', async () => {
    const item: FeedItem = { ...mentionsCard(1, 5), type: 'post', source: 'staff' };
    await show(item);
    expect(screen.queryByTestId(`${ID}-row-1`, HIDDEN)).toBeNull();
    expect(screen.getByText('Top-rated Freedom Fighters: the list as text.')).toBeTruthy();
  });

  it('knows a leaderboard when it sees one', () => {
    expect(isMentionsDetails(mentionsDetails(2))).toBe(true);
    expect(isMentionsDetails(undefined)).toBe(false);
  });
});

describe('a long list inside a card that grows', () => {
  it('has no fixed height anywhere on a row, so large text reflows instead of clipping', async () => {
    await show(mentionsCard(1, [leader(1, 5, { name: 'Test Person With A Very Long Name That Must Wrap Over Several Lines', department: 'Food and Beverage Service' })]));
    const row = flat(screen.getByTestId(`${ID}-row-1`).props.style);
    expect(row.height).toBeUndefined();
    const name = screen.getByText('Test Person With A Very Long Name That Must Wrap Over Several Lines');
    expect(name.props.numberOfLines).toBeUndefined();
    // Dynamic Type grows the text up to the kit's cap; the count and the place do not outgrow their chips.
    expect(name.props.allowFontScaling).toBe(true);
    await act(async () => undefined);
  });
});
