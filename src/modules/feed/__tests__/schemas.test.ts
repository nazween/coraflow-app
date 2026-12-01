import { cardKindOf, isStaffItem, uniqueByKey } from '../items';
import {
  feedItemSchema,
  isMentionsDetails,
  isPlanDetails,
  parseFeedItem,
  parseFeedItems,
  parseInstagramTiles,
  parseReactionAnswer,
  parseReactionMap,
} from '../schemas';

/** An entry as the server sends it (wave A plan 3.2), with the website's own noise left out. */
function wire(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    key: 'post_12',
    source: 'staff',
    type: 'post',
    post_id: 12,
    title: null,
    text: 'Hello from the test team.',
    author: { name: 'Test Poster', avatar_url: 'https://example.test/a.jpg', staff_id: 'TEST0001' },
    published_at: '2026-11-22T08:10:00+05:00',
    language: 'en',
    is_pinned: false,
    media: { type: 'image', url: 'https://example.test/1.jpg', images: ['https://example.test/1.jpg'] },
    rating: null,
    rating_image_url: null,
    reactions: { enabled: true, count: 3, reacted: false },
    join: null,
    link: null,
    can: { edit: true, delete: true },
    ...overrides,
  };
}

describe('every source and type of the plan (wave A 3.2)', () => {
  const SOURCES = ['staff', 'tripadvisor', 'google', 'booking', 'agoda', 'holidaycheck', 'instagram'];
  const TYPES = ['post', 'announcement', 'job', 'ta_mentions', 'trip', 'event', 'activity', 'review', 'instagram_post'];

  it.each(SOURCES)('reads source %s as it is, in lower case', (source) => {
    expect(parseFeedItem(wire({ source }))?.source).toBe(source);
    expect(parseFeedItem(wire({ source: source.toUpperCase() }))?.source).toBe(source);
  });

  it.each(TYPES)('reads type %s as it is', (type) => {
    expect(parseFeedItem(wire({ type }))?.type).toBe(type);
  });

  it('gives each type the card the plan names', () => {
    expect(TYPES.map((type) => [type, cardKindOf({ source: 'staff', type })])).toEqual([
      ['post', 'post'],
      ['announcement', 'post'],
      ['job', 'post'],
      ['ta_mentions', 'post'],
      ['trip', 'link'],
      ['event', 'link'],
      ['activity', 'link'],
      ['review', 'review'],
      ['instagram_post', 'instagram'],
    ]);
  });

  it('shows a type the app does not know as a plain text card, and keeps it', () => {
    const item = parseFeedItem(wire({ type: 'poll', source: 'newplatform' }));
    expect(item?.type).toBe('poll');
    expect(item?.source).toBe('newplatform');
    expect(cardKindOf(item!)).toBe('plain');
  });

  it('puts source staff and type ta_mentions on the Staff tab, and no review or Instagram post', () => {
    const staff = (source: string, type: string) => isStaffItem({ source, type });
    expect(staff('staff', 'post')).toBe(true);
    expect(staff('staff', 'announcement')).toBe(true);
    expect(staff('staff', 'trip')).toBe(true);
    expect(staff('staff', 'activity')).toBe(true);
    // A TripAdvisor mention is a staff post of the website whatever its source says.
    expect(staff('tripadvisor', 'ta_mentions')).toBe(true);
    for (const source of ['tripadvisor', 'google', 'booking', 'agoda', 'holidaycheck']) expect(staff(source, 'review')).toBe(false);
    expect(staff('instagram', 'instagram_post')).toBe(false);
  });
});

describe('a staff post', () => {
  it('keeps every field in the shape of the plan', () => {
    expect(parseFeedItem(wire())).toEqual({
      key: 'post_12',
      source: 'staff',
      type: 'post',
      post_id: 12,
      title: null,
      text: 'Hello from the test team.',
      author: { name: 'Test Poster', avatar_url: 'https://example.test/a.jpg', staff_id: 'TEST0001' },
      published_at: '2026-11-22T08:10:00+05:00',
      language: 'en',
      is_pinned: false,
      media: { type: 'image', url: 'https://example.test/1.jpg', images: ['https://example.test/1.jpg'] },
      rating: null,
      rating_image_url: null,
      reactions: { enabled: true, count: 3, reacted: false },
      join: null,
      link: null,
      can: { edit: true, delete: true },
    });
  });

  it('never lets the website field names through', () => {
    const item = parseFeedItem(wire({ id: 'post_12', author_photo: 'x', media_url: 'y', reaction_count: 99, user_reacted: true, likes_enabled: false }));
    expect(Object.keys(item!).sort()).toEqual(Object.keys(parseFeedItem(wire())!).sort());
    expect(item?.reactions).toEqual({ enabled: true, count: 3, reacted: false });
  });

  it('keeps all the pictures of an image post, and the first one is the box the card shows', () => {
    const item = parseFeedItem(wire({ media: { type: 'image', url: 'https://example.test/1.jpg', images: ['https://example.test/1.jpg', 'https://example.test/2.jpg'] } }));
    expect(item?.media.images).toEqual(['https://example.test/1.jpg', 'https://example.test/2.jpg']);
  });

  it('takes the first picture as the only one when the list is empty', () => {
    expect(parseFeedItem(wire({ media: { type: 'image', url: 'https://example.test/1.jpg', images: [] } }))?.media).toEqual({
      type: 'image',
      url: 'https://example.test/1.jpg',
      images: ['https://example.test/1.jpg'],
    });
  });

  it('keeps a YouTube id as an id, and refuses anything that is not one', () => {
    expect(parseFeedItem(wire({ media: { type: 'youtube', url: 'dQw4w9WgXcQ', images: [] } }))?.media).toEqual({ type: 'youtube', url: 'dQw4w9WgXcQ', images: [] });
    for (const url of ['https://youtube.com/watch?v=dQw4w9WgXcQ', 'short', 'dQw4w9WgXcQ&x=1', null, 12]) {
      expect(parseFeedItem(wire({ media: { type: 'youtube', url, images: [] } }))?.media).toEqual({ type: null, url: null, images: [] });
    }
  });

  it('drops a picture address that is not http or https', () => {
    const item = parseFeedItem(wire({ media: { type: 'image', url: 'javascript:alert(1)', images: ['file:///x.jpg', 'https://example.test/ok.jpg'] } }));
    expect(item?.media).toEqual({ type: 'image', url: 'https://example.test/ok.jpg', images: ['https://example.test/ok.jpg'] });
    expect(parseFeedItem(wire({ media: { type: 'image', url: 'ftp://x/y.jpg', images: [] } }))?.media).toEqual({ type: null, url: null, images: [] });
    expect(parseFeedItem(wire({ author: { name: 'A', avatar_url: 'javascript:1', staff_id: null } }))?.author.avatar_url).toBeNull();
  });

  it('reads media of any other kind as no media', () => {
    expect(parseFeedItem(wire({ media: { type: 'video', url: 'https://example.test/v.mp4', images: [] } }))?.media).toEqual({ type: null, url: null, images: [] });
    expect(parseFeedItem(wire({ media: null }))?.media).toEqual({ type: null, url: null, images: [] });
  });
});

describe('a review', () => {
  it('keeps the rating and its picture address, and a reviewer without a staff id', () => {
    const item = parseFeedItem(
      wire({
        key: 'ta_5',
        source: 'tripadvisor',
        type: 'review',
        post_id: null,
        title: 'A lovely stay',
        author: { name: 'Test Guest', avatar_url: null, staff_id: null },
        rating: 4.5,
        rating_image_url: 'https://example.test/bubbles.png',
        can: { edit: false, delete: false },
      }),
    );
    expect(item).toMatchObject({ key: 'ta_5', source: 'tripadvisor', type: 'review', post_id: null, rating: 4.5, rating_image_url: 'https://example.test/bubbles.png' });
    expect(item?.author).toEqual({ name: 'Test Guest', avatar_url: null, staff_id: null });
  });

  it('reads a rating that is not a number as no rating', () => {
    for (const rating of ['5', null, Number.NaN, -1, {}]) expect(parseFeedItem(wire({ rating }))?.rating).toBeNull();
  });
});

describe('trip, event and activity cards', () => {
  it('keeps the join facts and the link to the module', () => {
    const item = parseFeedItem(
      wire({
        key: 'trip_5',
        type: 'trip',
        join: { joinable: true, joined: false, full: false, current: 4, max: 10, participants: ['Test One', 'Test Two'] },
        link: { module: 'trip', route: '/m/trip/5' },
      }),
    );
    expect(item?.join).toEqual({ joinable: true, joined: false, full: false, current: 4, max: 10, participants: ['Test One', 'Test Two'] });
    expect(item?.link).toEqual({ module: 'trip', route: '/m/trip/5' });
  });

  it('keeps an activity with a link and no join', () => {
    const item = parseFeedItem(wire({ key: 'activity_8', type: 'activity', post_id: null, join: null, link: { module: 'activity', route: '/m/activity' } }));
    expect(item?.join).toBeNull();
    expect(item?.link).toEqual({ module: 'activity', route: '/m/activity' });
  });

  it('reads a link that lacks its module or its route as no link', () => {
    expect(parseFeedItem(wire({ link: { module: 'trip' } }))?.link).toBeNull();
    expect(parseFeedItem(wire({ link: { route: '/m/trip/5' } }))?.link).toBeNull();
    expect(parseFeedItem(wire({ link: 'trip' }))?.link).toBeNull();
  });

  it('makes a half-sent join safe', () => {
    expect(parseFeedItem(wire({ join: { current: '4', participants: [1, 'Test One', ''] } }))?.join).toEqual({
      joinable: false,
      joined: false,
      full: false,
      current: 0,
      max: 0,
      participants: ['Test One'],
    });
  });
});

describe('an Instagram card', () => {
  it('has a picture, the handle as its author and no heart', () => {
    const item = parseFeedItem(
      wire({
        key: 'instagram_9',
        source: 'instagram',
        type: 'instagram_post',
        post_id: null,
        author: { name: '@test_resort', avatar_url: null, staff_id: null },
        reactions: { enabled: false, count: 0, reacted: false },
        can: { edit: false, delete: false },
      }),
    );
    expect(item?.reactions.enabled).toBe(false);
    expect(cardKindOf(item!)).toBe('instagram');
  });
});

describe('a value the server did not send, or sent wrongly', () => {
  it('falls back to the quiet default for each field', () => {
    const item = parseFeedItem({ key: 'post_1' });
    expect(item).toEqual({
      key: 'post_1',
      source: 'staff',
      type: 'post',
      post_id: null,
      title: null,
      text: null,
      author: { name: '', avatar_url: null, staff_id: null },
      published_at: null,
      language: null,
      is_pinned: false,
      media: { type: null, url: null, images: [] },
      rating: null,
      rating_image_url: null,
      reactions: { enabled: false, count: 0, reacted: false },
      join: null,
      link: null,
      can: { edit: false, delete: false },
    });
  });

  it('treats blank text as no text, and keeps real text as it is', () => {
    expect(parseFeedItem(wire({ text: '   ', title: '' }))).toMatchObject({ text: null, title: null });
    expect(parseFeedItem(wire({ text: '  two  spaces\nand a line  ' }))?.text).toBe('  two  spaces\nand a line  ');
  });

  it('keeps a heart count that is a whole number of at least zero', () => {
    expect(parseFeedItem(wire({ reactions: { enabled: true, count: -4, reacted: true } }))?.reactions).toEqual({ enabled: true, count: 0, reacted: true });
    expect(parseFeedItem(wire({ reactions: { enabled: true, count: 2.6, reacted: false } }))?.reactions.count).toBe(3);
    expect(parseFeedItem(wire({ reactions: { enabled: 'yes', count: '3' } }))?.reactions).toEqual({ enabled: false, count: 0, reacted: false });
  });

  it('refuses an entry with no key, and anything that is not an object', () => {
    for (const bad of [{}, { key: '' }, { key: '  ' }, { key: 12 }, null, 'post_1', 7, []]) expect(parseFeedItem(bad)).toBeNull();
  });

  it('gives a staff post an id only when it is a whole number of at least 1', () => {
    expect(parseFeedItem(wire({ post_id: '12' }))?.post_id).toBe(12);
    for (const post_id of [0, -1, 1.5, 'x', null]) expect(parseFeedItem(wire({ post_id }))?.post_id).toBeNull();
  });
});

describe('a page of the feed', () => {
  it('leaves out the rows that are not entries and keeps the others in order', () => {
    const items = parseFeedItems([wire({ key: 'post_1' }), null, { text: 'no key' }, wire({ key: 'ta_2', type: 'review' }), 'x']);
    expect(items.map((item) => item.key)).toEqual(['post_1', 'ta_2']);
  });

  it('is an error when the answer is not a list at all', () => {
    expect(() => parseFeedItems({ items: [] })).toThrow(TypeError);
    expect(() => parseFeedItems(null)).toThrow(TypeError);
  });

  it('shows an entry once when two pages both carried it', () => {
    const items = parseFeedItems([wire({ key: 'post_1', text: 'first' }), wire({ key: 'post_2' }), wire({ key: 'post_1', text: 'second' })]);
    expect(uniqueByKey(items).map((item) => [item.key, item.text])).toEqual([
      ['post_1', 'first'],
      ['post_2', 'Hello from the test team.'],
    ]);
  });
});

describe('the Instagram strip', () => {
  it('keeps the five fields of a tile', () => {
    expect(
      parseInstagramTiles([{ id: 3, permalink: 'https://example.test/p/3', image_url: 'https://example.test/t.jpg', caption: 'Hi', posted_at: '2026-11-21T09:00:00+05:00', shortcode: 'ignored' }]),
    ).toEqual([{ id: 3, permalink: 'https://example.test/p/3', image_url: 'https://example.test/t.jpg', caption: 'Hi', posted_at: '2026-11-21T09:00:00+05:00' }]);
  });

  it('accepts a tile with no picture or caption, drops one with no id, and an empty list is fine', () => {
    const tiles = parseInstagramTiles([{ id: 1, permalink: 'https://example.test/p/1', image_url: null, caption: null, posted_at: null }, { permalink: 'https://example.test/p/2' }, 'x']);
    expect(tiles).toEqual([{ id: 1, permalink: 'https://example.test/p/1', image_url: null, caption: null, posted_at: null }]);
    expect(parseInstagramTiles([])).toEqual([]);
    expect(() => parseInstagramTiles({})).toThrow(TypeError);
  });

  it('never keeps an address that is not http or https', () => {
    expect(parseInstagramTiles([{ id: 1, permalink: 'javascript:alert(1)', image_url: 'data:text/html,x' }])[0]).toMatchObject({ permalink: null, image_url: null });
  });
});

describe('the heart counts', () => {
  it('reads the map by item key', () => {
    expect(parseReactionMap({ post_12: { count: 3, reacted: true }, ta_5: { count: 0, reacted: false } })).toEqual({
      post_12: { count: 3, reacted: true },
      ta_5: { count: 0, reacted: false },
    });
  });

  it('leaves out an entry that is not one, and a key that cannot be an item key', () => {
    expect(parseReactionMap({ post_1: { count: 1, reacted: true }, post_2: 'x', 'bad key': { count: 1, reacted: true }, post_3: null })).toEqual({
      post_1: { count: 1, reacted: true },
    });
    expect(() => parseReactionMap([])).toThrow(TypeError);
  });

  it('reads the answer of a heart, or nothing when it is not one', () => {
    expect(parseReactionAnswer({ count: 4, reacted: true })).toEqual({ count: 4, reacted: true });
    expect(parseReactionAnswer({ count: '4', reacted: true })).toBeNull();
    expect(parseReactionAnswer(null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------
// X-BE-02: the optional `details` of a guest-mentions, trip, event or activity card
// ---------------------------------------------------------------------------------------------------------

/** What the portal sends for a guest-mentions card (feed.md, `details`). Made-up people. */
function mentionsDetails(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    period_label: '21 Oct - 20 Nov 2026',
    total: 10,
    employees: 3,
    leaderboard: [
      { rank: 1, name: 'Test Alpha', department: 'Spa', count: 4, staff_id: 'TEST0901', avatar_url: 'https://portal.example.test/assets/images/TEST0901.png' },
      { rank: 2, name: 'Test Bravo', department: 'Front Office', count: 4, staff_id: 'TEST0902', avatar_url: null },
      { rank: 3, name: 'Test Charlie', department: null, count: 2, staff_id: 'TEST0903', avatar_url: null },
    ],
    ...overrides,
  };
}

/** What the portal sends for a trip card. */
function tripDetails(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    reference_id: '5',
    name: 'Test sandbank picnic',
    starts_at: '2026-12-03T08:30:00+05:00',
    starts_time: '08:30',
    starts_label: '03.12.2026 - 0830hrs',
    ends_at: '2026-12-03T17:05:00+05:00',
    ends_time: '17:05',
    ends_label: '03.12.2026 - 1705hrs',
    time_label: null,
    all_day: false,
    location: 'Resort jetty',
    department: 'Front Office',
    capacity: 12,
    joined: 2,
    seats_left: 10,
    participants: [{ name: 'Test Sailor', department: 'Spa', avatar_url: null }],
    ...overrides,
  };
}

describe('details of a guest-mentions card', () => {
  it('keeps every row in the order the server sent, with the place counted from 1', () => {
    const item = parseFeedItem(wire({ type: 'ta_mentions', details: mentionsDetails() }));
    expect(item?.details).toEqual({
      period_label: '21 Oct - 20 Nov 2026',
      total: 10,
      employees: 3,
      leaderboard: [
        { rank: 1, name: 'Test Alpha', department: 'Spa', count: 4, staff_id: 'TEST0901', avatar_url: 'https://portal.example.test/assets/images/TEST0901.png' },
        { rank: 2, name: 'Test Bravo', department: 'Front Office', count: 4, staff_id: 'TEST0902', avatar_url: null },
        { rank: 3, name: 'Test Charlie', department: null, count: 2, staff_id: 'TEST0903', avatar_url: null },
      ],
    });
  });

  it('keeps all the rows, not only the first ten (the card shows ten and a Show all)', () => {
    const rows = Array.from({ length: 14 }, (_, i) => ({ name: `Test Person ${i + 1}`, count: 20 - i }));
    const details = parseFeedItem(wire({ type: 'ta_mentions', details: mentionsDetails({ leaderboard: rows, total: 100, employees: 14 }) }))?.details;
    expect(details && 'leaderboard' in details ? details.leaderboard.map((row) => row.rank) : []).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
  });

  it('leaves out a row without a name, renumbers the others, and drops a picture that is not an address', () => {
    const details = parseFeedItem(
      wire({
        type: 'ta_mentions',
        details: mentionsDetails({
          leaderboard: ['junk', { name: '  ', count: 9 }, { rank: 7, name: ' Test Alpha ', count: 3, avatar_url: 'javascript:alert(1)' }, { name: 'Test Bravo', count: 'x' }],
        }),
      }),
    )?.details;
    expect(details).toMatchObject({
      leaderboard: [
        { rank: 1, name: 'Test Alpha', department: null, count: 3, staff_id: null, avatar_url: null },
        { rank: 2, name: 'Test Bravo', count: 0 },
      ],
    });
  });

  it('works the two totals out from the rows when the server leaves them out', () => {
    const details = parseFeedItem(wire({ type: 'ta_mentions', details: { leaderboard: [{ name: 'Test Alpha', count: 4 }, { name: 'Test Bravo', count: 3 }] } }))?.details;
    expect(details).toMatchObject({ period_label: null, total: 7, employees: 2 });
  });

  it('has no details when there is no leaderboard row to draw, so the card keeps its text', () => {
    for (const details of [mentionsDetails({ leaderboard: [] }), mentionsDetails({ leaderboard: 'x' }), { period_label: 'x' }, mentionsDetails({ leaderboard: [{ count: 3 }] })]) {
      const item = parseFeedItem(wire({ type: 'ta_mentions', details }));
      expect(item).not.toBeNull();
      expect(item).not.toHaveProperty('details');
    }
  });
});

describe('details of a trip, event or activity card', () => {
  it('keeps the facts of a trip', () => {
    expect(parseFeedItem(wire({ type: 'trip', details: tripDetails() }))?.details).toEqual(tripDetails());
  });

  it('reads the same shape for an event and for an activity', () => {
    const event = tripDetails({ ends_at: null, ends_time: null, ends_label: null, department: null, participants: [] });
    expect(parseFeedItem(wire({ type: 'event', details: event }))?.details).toEqual(event);

    const activity = tripDetails({
      reference_id: 4, // a number is kept as text
      ends_at: null,
      ends_label: null,
      time_label: '08:00 - 17:05',
      department: null,
      capacity: null,
      joined: null,
      seats_left: null,
      participants: [],
    });
    expect(parseFeedItem(wire({ type: 'activity', details: activity }))?.details).toEqual({ ...activity, reference_id: '4' });
  });

  it('turns a fact that is missing or the wrong kind into null, and never throws', () => {
    const details = parseFeedItem(
      wire({
        type: 'trip',
        details: { name: 'Test trip', starts_at: 'next Friday', starts_time: '8.30', ends_at: 5, capacity: '12', joined: -3, seats_left: Number.NaN, all_day: 'maybe', participants: 'x', location: 42 },
      }),
    )?.details;
    expect(details).toEqual({
      reference_id: null,
      name: 'Test trip',
      starts_at: null,
      starts_time: null,
      starts_label: null,
      ends_at: null,
      ends_time: null,
      ends_label: null,
      time_label: null,
      all_day: false,
      location: null,
      department: null,
      capacity: null,
      joined: 0,
      seats_left: null,
      participants: [],
    });
  });

  it('keeps the people who have a name, with a picture only when it is an address', () => {
    const details = parseFeedItem(
      wire({ type: 'trip', details: tripDetails({ participants: [{ name: 'Test Alpha', department: 'Spa', avatar_url: 'https://portal.example.test/a.png' }, { name: '' }, 'junk', { name: 'Test Bravo', avatar_url: 'file:///x' }] }) }),
    )?.details;
    expect(details).toMatchObject({
      participants: [
        { name: 'Test Alpha', department: 'Spa', avatar_url: 'https://portal.example.test/a.png' },
        { name: 'Test Bravo', department: null, avatar_url: null },
      ],
    });
  });

  it('tolerates a key it does not know and does not pass it on', () => {
    const details = parseFeedItem(wire({ type: 'trip', details: tripDetails({ vessel: 'Test boat', extra: { deep: true } }) }))?.details;
    expect(details).toEqual(tripDetails());
    expect(details).not.toHaveProperty('vessel');
  });

  it('has no details when the card has nothing to draw', () => {
    const empty = tripDetails({ name: null, starts_label: null, ends_label: null, time_label: null, location: null });
    expect(parseFeedItem(wire({ type: 'trip', details: empty }))).not.toHaveProperty('details');
    expect(parseFeedItem(wire({ type: 'event', details: {} }))).not.toHaveProperty('details');
  });
});

describe('an entry without usable details looks exactly as it did before', () => {
  it('has no details key when the server sent none, null, or something that is not an object', () => {
    const plain = parseFeedItem(wire({ type: 'trip' }));
    expect(plain).not.toHaveProperty('details');

    for (const details of [null, 'x', 7, [], true]) {
      const item = parseFeedItem(wire({ type: 'trip', details }));
      expect(item).toEqual(plain);
      expect(item).not.toHaveProperty('details');
    }
  });

  it('ignores details on a card that has none by its type', () => {
    for (const type of ['post', 'announcement', 'job', 'review', 'instagram_post', 'poll']) {
      expect(parseFeedItem(wire({ type, details: tripDetails() }))).not.toHaveProperty('details');
    }
  });

  it('does not read a trip card as a leaderboard, or the other way round', () => {
    expect(parseFeedItem(wire({ type: 'trip', details: mentionsDetails() }))).not.toHaveProperty('details');
    expect(parseFeedItem(wire({ type: 'ta_mentions', details: tripDetails() }))).not.toHaveProperty('details');
  });

  it('leaves every other field exactly as it was', () => {
    const without = parseFeedItem(wire({ type: 'trip' }));
    const withDetails = parseFeedItem(wire({ type: 'trip', details: tripDetails() }));
    const { details, ...rest } = withDetails!;
    expect(details).toBeDefined();
    expect(rest).toEqual(without);
  });

  it('keeps the details of each entry of a page and drops them for the entries that have none', () => {
    const page = parseFeedItems([
      wire({ key: 'post_1', type: 'ta_mentions', details: mentionsDetails() }),
      wire({ key: 'post_2', type: 'trip', details: null }),
      wire({ key: 'post_3', type: 'event', details: tripDetails() }),
      wire({ key: 'post_4' }),
    ]);
    expect(page.map((entry) => [entry.key, 'details' in entry])).toEqual([
      ['post_1', true],
      ['post_2', false],
      ['post_3', true],
      ['post_4', false],
    ]);
  });
});

describe('the declared shape and the narrowing helpers', () => {
  it('keeps feedItemSchema a plain object whose shape lists the 18 keys the server sends, details included', () => {
    const shape = (feedItemSchema as unknown as { shape?: Record<string, unknown> }).shape;
    expect(Object.keys(shape ?? {})).toEqual([
      'key',
      'source',
      'type',
      'post_id',
      'title',
      'text',
      'author',
      'published_at',
      'language',
      'is_pinned',
      'media',
      'rating',
      'rating_image_url',
      'reactions',
      'join',
      'link',
      'can',
      'details',
    ]);
  });

  it('tells a leaderboard from a trip, event or activity', () => {
    const mentions = parseFeedItem(wire({ type: 'ta_mentions', details: mentionsDetails() }))?.details;
    const trip = parseFeedItem(wire({ type: 'trip', details: tripDetails() }))?.details;
    expect(isMentionsDetails(mentions)).toBe(true);
    expect(isPlanDetails(mentions)).toBe(false);
    expect(isPlanDetails(trip)).toBe(true);
    expect(isMentionsDetails(trip)).toBe(false);
    expect(isMentionsDetails(undefined)).toBe(false);
    expect(isPlanDetails(null)).toBe(false);
  });
});
