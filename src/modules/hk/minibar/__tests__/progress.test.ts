/**
 * What is typed on a Minibar card is kept on the phone until the portal has it (the auto-save of progress): what waits, what was
 * sent, what comes back when the portal is asked again. Pure state: the sender is a stand-in, no React.
 */
import { fullItems, TEST_DATE } from '../testing/portal';
import { DraftBook, PROGRESS_DEBOUNCE_MS, type ProgressSender } from '../progress';

const KEYS = ['coca_cola', 'sprite', 'beer'];
/** A sheet as the sender gets it: the three keys it was given, the others left out. */
const sheet = (counts: Record<string, number> = {}): Record<string, number> => Object.fromEntries(KEYS.map((key) => [key, counts[key] ?? 0]));
const CARD = '101';
const OTHER_DAY = '2026-11-26';

/** A sender that notes what it was asked and can hold one answer back. */
function recorder() {
  const calls: [string, Record<string, unknown>][] = [];
  let holding: Promise<void> | null = null;
  let failing = false;
  const send: ProgressSender = async (card, body) => {
    calls.push([card, body]);
    if (holding) await holding;
    return failing ? null : '09:30';
  };
  return {
    calls,
    send,
    hold(): () => void {
      let release: () => void = () => undefined;
      holding = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        holding = null;
        release();
      };
    },
    fail() {
      failing = true;
    },
  };
}

function opened(book: DraftBook) {
  return book.open(CARD, TEST_DATE, { items: fullItems({ coca_cola: 1 }), second_items: fullItems(), notes: 'Kept by the portal' });
}

describe('the draft of a card', () => {
  it('waits 800 ms after the last change', () => {
    expect(PROGRESS_DEBOUNCE_MS).toBe(800);
  });

  it('starts from what the portal kept and has nothing to send', async () => {
    const book = new DraftBook();
    const draft = opened(book);
    expect(draft).toMatchObject({ date: TEST_DATE, items: fullItems({ coca_cola: 1 }), notes: 'Kept by the portal', status: 'clean', savedAt: null });
    expect(draft.dirty).toEqual({ items: false, second_items: false, notes: false });
    expect(await book.flush(CARD, recorder().send, KEYS)).toBe(false);
  });

  it('sends what is waiting, with the service day, and marks it saved with the time the portal gives', async () => {
    const book = new DraftBook();
    opened(book);
    book.set(CARD, 'items', fullItems({ coca_cola: 3 }));
    book.set(CARD, 'notes', 'Two waters short');
    const draft = book.get(CARD);
    expect(draft?.dirty).toEqual({ items: true, second_items: false, notes: true });
    expect(draft?.status).toBe('unsaved');

    const lines = recorder();
    expect(await book.flush(CARD, lines.send, KEYS)).toBe(true);
    expect(lines.calls).toEqual([[CARD, { items: sheet({ coca_cola: 3 }), notes: 'Two waters short', entry_date: TEST_DATE }]]);
    expect(book.get(CARD)).toMatchObject({ status: 'saved', savedAt: '09:30', dirty: { items: false, second_items: false, notes: false } });
    // Nothing waits any more: asking again sends nothing.
    expect(await book.flush(CARD, lines.send, KEYS)).toBe(false);
    expect(lines.calls).toHaveLength(1);
  });

  it('keeps a change made while a save was on its way, and sends it next', async () => {
    const book = new DraftBook();
    opened(book);
    const lines = recorder();
    book.set(CARD, 'items', fullItems({ coca_cola: 2 }));
    const release = lines.hold();
    const first = book.flush(CARD, lines.send, KEYS);
    expect(book.get(CARD)?.status).toBe('saving');

    book.set(CARD, 'items', fullItems({ coca_cola: 5 }));
    release();
    await first;

    expect(book.get(CARD)).toMatchObject({ status: 'unsaved', dirty: { items: true, second_items: false, notes: false } });
    expect(await book.flush(CARD, lines.send, KEYS)).toBe(true);
    expect(lines.calls[1][1]).toEqual({ items: sheet({ coca_cola: 5 }), entry_date: TEST_DATE });
    expect(book.get(CARD)?.status).toBe('saved');
  });

  it('sends once more by itself when it was asked again while a save was on its way', async () => {
    const book = new DraftBook();
    opened(book);
    const lines = recorder();
    book.set(CARD, 'notes', 'First');
    const release = lines.hold();
    const sending = book.flush(CARD, lines.send, KEYS);
    book.set(CARD, 'notes', 'Second');
    await book.flush(CARD, lines.send, KEYS);
    release();
    await sending;
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    expect(lines.calls.map(([, body]) => body.notes)).toEqual(['First', 'Second']);
    expect(book.get(CARD)).toMatchObject({ status: 'saved', notes: 'Second' });
  });

  it('keeps everything waiting when the portal did not take it, and says so without throwing', async () => {
    const book = new DraftBook();
    opened(book);
    const lines = recorder();
    lines.fail();
    book.set(CARD, 'second_items', fullItems({ beer: 2 }));
    expect(await book.flush(CARD, lines.send, KEYS)).toBe(true);
    expect(book.get(CARD)).toMatchObject({ status: 'unsaved', savedAt: null, dirty: { items: false, second_items: true, notes: false } });
    expect(lines.calls[0][1]).toEqual({ second_items: sheet({ beer: 2 }), entry_date: TEST_DATE });
    // The next try sends the same again.
    expect(await book.flush(CARD, lines.send, KEYS)).toBe(true);
    expect(lines.calls).toHaveLength(2);
  });

  it('does not send the same card twice at once', async () => {
    const book = new DraftBook();
    opened(book);
    const lines = recorder();
    const release = lines.hold();
    book.set(CARD, 'notes', 'Once');
    const first = book.flush(CARD, lines.send, KEYS);
    await book.flush(CARD, lines.send, KEYS);
    release();
    await first;
    expect(lines.calls).toHaveLength(1);
  });
});

describe('the portal and the phone agree', () => {
  it('takes what the portal kept when nothing is waiting', () => {
    const book = new DraftBook();
    opened(book);
    book.adopt(CARD, TEST_DATE, { items: fullItems({ sprite: 4 }), second_items: fullItems(), notes: 'Typed on another phone' });
    expect(book.get(CARD)).toMatchObject({ items: fullItems({ sprite: 4 }), notes: 'Typed on another phone', status: 'clean' });
    expect(book.get(CARD)?.dirty.items).toBe(false);
  });

  it('keeps what is typed on this phone while it is waiting, even after it was sent', () => {
    const book = new DraftBook();
    opened(book);
    book.set(CARD, 'items', fullItems({ beer: 1 }));
    book.adopt(CARD, TEST_DATE, { items: fullItems({ sprite: 4 }), second_items: fullItems(), notes: 'Typed on another phone' });
    expect(book.get(CARD)?.items).toEqual(fullItems({ beer: 1 }));
    // A clean draft follows the portal; a note typed here that was saved stays as it was typed only while clean.
    expect(book.get(CARD)?.notes).toBe('Typed on another phone');
  });

  it('does not put back an older copy that the portal read before its auto-save landed, and takes a newer read', async () => {
    const book = new DraftBook();
    const lines = recorder();
    opened(book);
    // The board is asked for (a notice about this very tap), then the change is typed and its auto-save is kept.
    const askedBefore = Date.now() - 1;
    book.set(CARD, 'items', fullItems({ beer: 2 }));
    book.set(CARD, 'notes', 'Two beers left');
    await book.flush(CARD, lines.send, KEYS);
    expect(book.get(CARD)).toMatchObject({ status: 'saved', dirty: { items: false, second_items: false, notes: false } });

    // That board's answer arrives now, with the progress as it was before the change: the draft keeps its values.
    const older = { items: fullItems({ coca_cola: 1 }), second_items: fullItems(), notes: 'Kept by the portal' };
    book.adopt(CARD, TEST_DATE, older, askedBefore);
    expect(book.get(CARD)).toMatchObject({ items: fullItems({ beer: 2 }), notes: 'Two beers left', status: 'saved' });

    // A board asked for after the save is newer: what it holds (another phone's change) is taken.
    const newer = { items: fullItems({ sprite: 3 }), second_items: fullItems(), notes: 'Typed on another phone' };
    book.adopt(CARD, TEST_DATE, newer, Date.now() + 1);
    expect(book.get(CARD)).toMatchObject({ items: fullItems({ sprite: 3 }), notes: 'Typed on another phone' });
  });

  it('tries a failed auto-save again by itself while online, after each wait, and stops at a wipe', async () => {
    jest.useFakeTimers();
    try {
      let online = true;
      const book = new DraftBook({ isOnline: () => online, retryMs: [5000, 15000] });
      const lines = recorder();
      lines.fail();
      opened(book);
      book.set(CARD, 'notes', 'Typed and left');
      await book.flush(CARD, lines.send, KEYS);
      expect(lines.calls).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(4999);
      expect(lines.calls).toHaveLength(1);
      await jest.advanceTimersByTimeAsync(1);
      expect(lines.calls).toHaveLength(2);
      // Offline when the second wait runs out: nothing is sent (the connection coming back sends it).
      online = false;
      await jest.advanceTimersByTimeAsync(15000);
      expect(lines.calls).toHaveLength(2);
      // The tries are used up: nothing more by itself.
      online = true;
      await jest.advanceTimersByTimeAsync(60000);
      expect(lines.calls).toHaveLength(2);

      // A new change starts the tries over; a wipe stops them.
      book.set(CARD, 'notes', 'Typed again');
      await book.flush(CARD, lines.send, KEYS);
      expect(lines.calls).toHaveLength(3);
      book.forgetAll();
      await jest.advanceTimersByTimeAsync(60000);
      expect(lines.calls).toHaveLength(3);
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps its own note when the portal gives it back without the spaces and line breaks around it", async () => {
    const book = new DraftBook();
    const lines = recorder();
    const kept = { items: fullItems({ coca_cola: 1 }), second_items: fullItems() };
    opened(book);

    // A space typed before a pause went to the portal, which keeps the note without it.
    book.set(CARD, 'notes', 'Two waters ');
    await book.flush(CARD, lines.send, KEYS);
    expect(book.get(CARD)?.dirty.notes).toBe(false);
    book.adopt(CARD, TEST_DATE, { ...kept, notes: 'Two waters' });
    expect(book.get(CARD)?.notes).toBe('Two waters ');

    // The same for a line break at the end, and for line breaks the portal tidies.
    book.set(CARD, 'notes', 'First line\r\nsecond line\n');
    await book.flush(CARD, lines.send, KEYS);
    book.adopt(CARD, TEST_DATE, { ...kept, notes: 'First line\nsecond line' });
    expect(book.get(CARD)?.notes).toBe('First line\r\nsecond line\n');

    // What the portal kept of that note still stands in for it on the board: nothing is waiting.
    expect(book.get(CARD)).toMatchObject({ status: 'saved', dirty: { items: false, second_items: false, notes: false } });

    // A note another phone typed is another note: it replaces this one.
    book.adopt(CARD, TEST_DATE, { ...kept, notes: 'Typed on another phone' });
    expect(book.get(CARD)?.notes).toBe('Typed on another phone');

    // Spaces only are nobody's note: the portal has nothing, and what was typed stays as it is until more is typed.
    book.set(CARD, 'notes', '   ');
    await book.flush(CARD, lines.send, KEYS);
    book.adopt(CARD, TEST_DATE, { ...kept, notes: '' });
    expect(book.get(CARD)?.notes).toBe('   ');
  });

  it('starts over on another service day', () => {
    const book = new DraftBook();
    opened(book);
    book.set(CARD, 'notes', 'Yesterday');
    const fresh = book.open(CARD, OTHER_DAY, { items: fullItems({ sprite: 1 }), second_items: fullItems(), notes: '' });
    expect(fresh).toMatchObject({ date: OTHER_DAY, notes: '', status: 'clean', items: fullItems({ sprite: 1 }) });
    expect(book.get(CARD)).toBe(fresh);
  });

  it('forgets the quantities when the card is saved (they are the card now) and keeps the note', () => {
    const book = new DraftBook();
    opened(book);
    book.set(CARD, 'items', fullItems({ beer: 9 }));
    book.set(CARD, 'second_items', fullItems({ beer: 1 }));
    book.set(CARD, 'notes', 'Still wanted');
    book.dropItems(CARD, KEYS);
    book.dropSecond(CARD, KEYS);
    const draft = book.get(CARD);
    expect(draft?.items).toEqual(sheet());
    expect(draft?.second_items).toEqual(sheet());
    expect(draft?.dirty).toEqual({ items: false, second_items: false, notes: true });
    expect(draft?.notes).toBe('Still wanted');
  });

  it('keeps what is typed for the second refill while it is open, and forgets it once it is saved', () => {
    const book = new DraftBook();
    opened(book);
    book.set(CARD, 'second_items', fullItems({ beer: 2 }));
    book.dropItems(CARD, KEYS);
    expect(book.get(CARD)?.second_items).toEqual(fullItems({ beer: 2 }));
    expect(book.get(CARD)?.dirty.second_items).toBe(true);
    book.dropSecond(CARD, KEYS);
    expect(book.get(CARD)?.second_items).toEqual(sheet());
    expect(book.get(CARD)?.dirty.second_items).toBe(false);
  });

  it('tells a screen when a draft changed', () => {
    const book = new DraftBook();
    opened(book);
    const seen: string[] = [];
    const stop = book.subscribe((card) => seen.push(card));
    book.set(CARD, 'notes', 'Hello');
    book.forget(CARD);
    stop();
    book.set(CARD, 'notes', 'Unheard');
    expect(seen).toEqual([CARD, CARD]);
  });

  it('is no longer "not saved" when the field that waited was dropped', () => {
    const book = new DraftBook();
    opened(book);
    // Typed with no signal, and then the card was saved: nothing of it waits any more.
    book.set(CARD, 'items', fullItems({ beer: 2 }));
    expect(book.get(CARD)?.status).toBe('unsaved');
    book.dropItems(CARD, KEYS);
    expect(book.get(CARD)).toMatchObject({ status: 'clean', savedAt: null, dirty: { items: false, second_items: false, notes: false } });

    // The same for the second refill.
    book.set(CARD, 'second_items', fullItems({ beer: 1 }));
    book.dropSecond(CARD, KEYS);
    expect(book.get(CARD)?.status).toBe('clean');

    // A note that still waits keeps saying so.
    book.set(CARD, 'items', fullItems({ beer: 2 }));
    book.set(CARD, 'notes', 'Still waiting');
    book.dropItems(CARD, KEYS);
    expect(book.get(CARD)).toMatchObject({ status: 'unsaved', dirty: { items: false, second_items: false, notes: true } });
  });

  it('says "Saved" again, with its time, when a field typed after a save is dropped', async () => {
    const book = new DraftBook();
    const lines = recorder();
    opened(book);
    book.set(CARD, 'notes', 'Saved at half past nine');
    await book.flush(CARD, lines.send, KEYS);
    expect(book.get(CARD)).toMatchObject({ status: 'saved', savedAt: '09:30' });

    // Typed with no signal after that save, then the card was saved.
    lines.fail();
    book.set(CARD, 'items', fullItems({ beer: 2 }));
    expect(await book.flush(CARD, lines.send, KEYS)).toBe(true);
    expect(book.get(CARD)?.status).toBe('unsaved');
    book.dropItems(CARD, KEYS);
    expect(book.get(CARD)).toMatchObject({ status: 'saved', savedAt: '09:30', dirty: { items: false, second_items: false, notes: false } });
  });

  it('stays "saving" when a field is dropped while a save is on its way', async () => {
    const book = new DraftBook();
    opened(book);
    const lines = recorder();
    book.set(CARD, 'items', fullItems({ beer: 2 }));
    const release = lines.hold();
    const sending = book.flush(CARD, lines.send, KEYS);
    // Another phone saved the card while this save was out.
    book.dropItems(CARD, KEYS);
    expect(book.get(CARD)?.status).toBe('saving');
    release();
    expect(await sending).toBe(true);
    expect(book.get(CARD)).toMatchObject({ status: 'saved', dirty: { items: false, second_items: false, notes: false } });
  });

  it('keeps the outcome chosen on this phone, sends nothing for it, and is back at Refill once the card is saved', async () => {
    const book = new DraftBook();
    const lines = recorder();
    opened(book);
    expect(book.get(CARD)?.outcome).toBe('refill');
    book.choose(CARD, 'dnd');
    expect(book.get(CARD)?.outcome).toBe('dnd');
    // The portal's progress has no outcome: nothing waits for the choice, and nothing is sent.
    expect(book.get(CARD)).toMatchObject({ status: 'clean', dirty: { items: false, second_items: false, notes: false } });
    expect(await book.flush(CARD, lines.send, KEYS)).toBe(false);
    expect(lines.calls).toHaveLength(0);
    // A board answer changes nothing about it.
    book.adopt(CARD, TEST_DATE, { items: fullItems(), second_items: fullItems(), notes: '' });
    expect(book.get(CARD)?.outcome).toBe('dnd');

    // The card is saved, with or without quantities of its own: the choice went with the sheet it belonged to.
    book.dropItems(CARD, KEYS);
    expect(book.get(CARD)?.outcome).toBe('refill');

    // Another service day starts at Refill too.
    book.choose(CARD, 'refused');
    book.open(CARD, OTHER_DAY, { items: fullItems(), second_items: fullItems(), notes: '' });
    expect(book.get(CARD)?.outcome).toBe('refill');
  });

  it('sends what is waiting on every card of the service day when asked, and nothing else', async () => {
    const book = new DraftBook();
    const lines = recorder();
    const blank = { items: fullItems(), second_items: fullItems(), notes: '' };
    for (const card of [CARD, '102', '218']) book.open(card, TEST_DATE, blank);
    book.open('888', OTHER_DAY, blank);
    // Nothing waits anywhere.
    expect(await book.flushWaiting(lines.send, KEYS, TEST_DATE)).toBe(false);

    book.set('102', 'notes', 'Typed with no signal');
    book.set('218', 'second_items', fullItems({ beer: 1 }));
    // A draft of another day is not sent: the portal refuses it.
    book.set('888', 'notes', 'Yesterday');

    expect(await book.flushWaiting(lines.send, KEYS, TEST_DATE)).toBe(true);
    expect(lines.calls).toEqual([
      ['102', { notes: 'Typed with no signal', entry_date: TEST_DATE }],
      ['218', { second_items: sheet({ beer: 1 }), entry_date: TEST_DATE }],
    ]);
    expect(book.get('102')?.status).toBe('saved');
    expect(book.get('218')?.status).toBe('saved');
    expect(book.get('888')?.dirty.notes).toBe(true);

    // Nothing waits any more on the service day.
    expect(await book.flushWaiting(lines.send, KEYS, TEST_DATE)).toBe(false);
    expect(lines.calls).toHaveLength(2);
  });

  it('asks again a card whose save is on its way, so a change made during it goes out too', async () => {
    const book = new DraftBook();
    const lines = recorder();
    opened(book);
    book.set(CARD, 'notes', 'First');
    const release = lines.hold();
    const sending = book.flush(CARD, lines.send, KEYS);
    book.set(CARD, 'notes', 'Second');
    // Nothing more starts for the card while its save is out.
    expect(await book.flushWaiting(lines.send, KEYS, TEST_DATE)).toBe(false);
    expect(lines.calls).toHaveLength(1);
    // What was typed meanwhile goes out once the first save settled.
    release();
    await sending;
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    expect(lines.calls.map(([, body]) => body.notes)).toEqual(['First', 'Second']);
    expect(book.get(CARD)).toMatchObject({ status: 'saved', notes: 'Second' });
  });

  it('forgets every draft at a wipe, and drops the answer of a save that was on its way', async () => {
    const book = new DraftBook();
    opened(book);
    const lines = recorder();
    book.set(CARD, 'notes', 'Typed by the one who leaves');
    const release = lines.hold();
    const sending = book.flush(CARD, lines.send, KEYS);
    const seen: string[] = [];
    book.subscribe((card) => seen.push(card));

    book.forgetAll();
    expect(book.get(CARD)).toBeNull();
    expect(seen).toEqual([CARD]);

    // The next person on the same phone types on the same card before the answer of that save arrives.
    opened(book);
    book.set(CARD, 'notes', 'Typed by the one who comes');
    release();
    expect(await sending).toBe(false);

    // The late answer is for nobody: the new note is still waiting, not marked saved.
    expect(book.get(CARD)).toMatchObject({ notes: 'Typed by the one who comes', status: 'unsaved', savedAt: null });
    expect(book.get(CARD)?.dirty.notes).toBe(true);
    expect(await book.flush(CARD, lines.send, KEYS)).toBe(true);
    expect(lines.calls.map(([, body]) => body.notes)).toEqual(['Typed by the one who leaves', 'Typed by the one who comes']);
  });

  it('is emptied by the wipe of the app (sign-out, End shift), as the module does for its refusals', () => {
    const found: { wipe: (() => void) | null; book: DraftBook | null } = { wipe: null, book: null };
    jest.isolateModules(() => {
      // The app's wipe is stood in for, so that this test runs no hook but the Minibar's own.
      jest.doMock('@/lib/storage', () => ({
        registerWipeHook: (name: string, fn: () => void) => {
          if (name === 'hk.minibar.drafts') found.wipe = fn;
          return () => undefined;
        },
      }));
      const fresh = jest.requireActual<typeof import('../progress')>('../progress');
      found.book = fresh.draftBook;
      fresh.draftBook.open(CARD, TEST_DATE, { items: fullItems(), second_items: fullItems(), notes: '' });
      fresh.draftBook.set(CARD, 'notes', 'Typed by the one who leaves');
    });
    expect(found.wipe).not.toBeNull();
    expect(found.book?.get(CARD)?.notes).toBe('Typed by the one who leaves');

    found.wipe?.();
    expect(found.book?.get(CARD)).toBeNull();
    jest.dontMock('@/lib/storage');
  });
});
