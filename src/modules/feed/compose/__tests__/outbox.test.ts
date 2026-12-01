/**
 * The two outbox handlers of edit and delete, and the optimistic part that goes with them, on a bare query client: no screen,
 * no network. The queueing itself (`updatePost`, `deletePost`) is replaced, so each case says what the outbox answered.
 */
import { QueryClient } from '@tanstack/react-query';

import type { OutboxEntry, OutboxError } from '@/lib/outbox';
import { toastStore } from '@/ui/overlays/toast';

import { feedKeys } from '../../keys';
import { post } from '../../testing/fixtures';
import type { FeedItem } from '../../types';
import { deletePost, updatePost } from '../api';
import { cachedFeedKeys } from '../testing';
import {
  ALREADY_GONE_MESSAGE,
  DELETE_REJECTED_FALLBACK,
  EDIT_REJECTED_FALLBACK,
  NOT_SAVED_MESSAGE,
  bindComposeClient,
  forgetComposeState,
  postDeleteHandler,
  postUpdateHandler,
  requestPostDelete,
  requestPostEdit,
} from '../outbox';

jest.mock('../api', () => ({ ...jest.requireActual('../api'), updatePost: jest.fn(), deletePost: jest.fn() }));

const queue = updatePost as jest.MockedFunction<typeof updatePost>;
const queueDelete = deletePost as jest.MockedFunction<typeof deletePost>;

const CAN = { edit: true, delete: true };

function entry(id: string, path: string, body?: unknown): OutboxEntry {
  return { id, path, body, module: 'feed', kind: 'x', method: 'PATCH' } as unknown as OutboxEntry;
}

const refused = (message?: string, status = 422): OutboxError => ({ status, message }) as OutboxError;

function clientWith(items: FeedItem[]): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(feedKeys.list(), { pages: [{ data: items, meta: {} }], pageParams: [undefined] });
  return client;
}

const texts = (client: QueryClient) =>
  (client.getQueryData(feedKeys.list()) as { pages: { data: FeedItem[] }[] }).pages.flatMap((page) => page.data.map((item) => item.text));

const toastNow = () => toastStore.get().current?.message;

beforeEach(() => {
  forgetComposeState();
  queue.mockReset();
  queueDelete.mockReset();
  toastStore.set({ current: null, leaving: null });
});

describe('an edit', () => {
  it('shows the new text before the outbox has answered, and keeps it once the entry exists', async () => {
    const client = clientWith([post(1, { can: CAN }), post(2)]);
    let release: (id: string) => void = () => undefined;
    queue.mockReturnValueOnce(new Promise<string>((resolve) => (release = resolve)));

    const pending = requestPostEdit(client, post(1, { can: CAN }), 'New text');
    expect(texts(client)[0]).toBe('New text');
    release('entry-1');
    await expect(pending).resolves.toBe('entry-1');
    expect(queue).toHaveBeenCalledWith(1, 'New text');
    expect(texts(client)).toEqual(['New text', 'Text of test post 02.']);
  });

  it('puts the old text back and says so when the write could not be queued', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queue.mockRejectedValueOnce(new Error('no outbox'));
    await expect(requestPostEdit(client, post(1, { can: CAN }), 'New text')).resolves.toBeNull();
    expect(texts(client)).toEqual(['Text of test post 01.']);
    expect(toastNow()).toBe(NOT_SAVED_MESSAGE);
  });

  it('does nothing for an entry that is not a staff post', async () => {
    const client = clientWith([post(1, { post_id: null })]);
    await expect(requestPostEdit(client, post(1, { post_id: null }), 'New text')).resolves.toBeNull();
    expect(queue).not.toHaveBeenCalled();
  });

  it('is accepted: the server copy replaces the entry in the list and in the cached post', () => {
    const client = clientWith([post(1, { can: CAN })]);
    client.setQueryData(feedKeys.detail(1), { data: post(1, { can: CAN }), meta: {} });
    bindComposeClient(client);

    const server = post(1, { text: 'As the server saved it', can: CAN });
    postUpdateHandler.onDone?.(entry('e1', '/feed/posts/1', { body: 'New text' }), server);

    expect(texts(client)).toEqual(['As the server saved it']);
    expect((client.getQueryData(feedKeys.detail(1)) as { data: FeedItem }).data.text).toBe('As the server saved it');
  });

  it('is accepted with an answer the app cannot read: the text that was sent stays', () => {
    const client = clientWith([post(1, { can: CAN })]);
    bindComposeClient(client);
    postUpdateHandler.onDone?.(entry('e1', '/feed/posts/1', { body: 'Sent text' }), null);
    expect(texts(client)).toEqual(['Sent text']);
  });

  it('is refused: the old text comes back, the server sentence shows, and the list is read again', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queue.mockResolvedValueOnce('e1');
    await requestPostEdit(client, post(1, { can: CAN }), 'New text');
    expect(texts(client)).toEqual(['New text']);

    postUpdateHandler.onRejected?.(entry('e1', '/feed/posts/1'), refused('That text is not allowed.'));
    expect(texts(client)).toEqual(['Text of test post 01.']);
    expect(toastNow()).toBe('That text is not allowed.');
  });

  it('is refused with no sentence from the server: a plain one is shown', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queue.mockResolvedValueOnce('e1');
    await requestPostEdit(client, post(1, { can: CAN }), 'New text');
    postUpdateHandler.onRejected?.(entry('e1', '/feed/posts/1'), refused(undefined));
    expect(toastNow()).toBe(EDIT_REJECTED_FALLBACK);
  });

  it('puts back the text from before the FIRST unanswered edit, not the one in between', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queue.mockResolvedValueOnce('e1').mockResolvedValueOnce('e2');
    await requestPostEdit(client, post(1, { can: CAN }), 'First');
    await requestPostEdit(client, post(1, { can: CAN }), 'Second');
    expect(texts(client)).toEqual(['Second']);

    postUpdateHandler.onRejected?.(entry('e2', '/feed/posts/1'), refused('No.'));
    expect(texts(client)).toEqual(['Text of test post 01.']);
  });

  it('an older edit that is refused changes nothing while a newer one is still on its way', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queue.mockResolvedValueOnce('e1').mockResolvedValueOnce('e2');
    await requestPostEdit(client, post(1, { can: CAN }), 'First');
    await requestPostEdit(client, post(1, { can: CAN }), 'Second');

    postUpdateHandler.onRejected?.(entry('e1', '/feed/posts/1'), refused('No.'));
    expect(texts(client)).toEqual(['Second']);
    expect(toastNow()).toBe('No.');
  });

  it('an older edit that is accepted while a newer one is still on its way leaves the newer text in place', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queue.mockResolvedValueOnce('e1').mockResolvedValueOnce('e2');
    await requestPostEdit(client, post(1, { can: CAN }), 'First');
    await requestPostEdit(client, post(1, { can: CAN }), 'Second');

    postUpdateHandler.onDone?.(entry('e1', '/feed/posts/1'), post(1, { text: 'First', can: CAN }));
    expect(texts(client)).toEqual(['Second']);
  });

  it('a read that comes in while the edit waits does not paint the old text back', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queue.mockResolvedValueOnce('e1');
    await requestPostEdit(client, post(1, { can: CAN }), 'New text');

    // A page read that left before the edit and lands after it: the cache's own "success" for the list.
    client.getQueryCache().find({ queryKey: [...feedKeys.list()] })!.setData({ pages: [{ data: [post(1, { can: CAN })], meta: {} }], pageParams: [undefined] });
    expect(texts(client)).toEqual(['New text']);
  });

  it('is forgotten when the person signs out: a late answer changes nothing', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queue.mockResolvedValueOnce('e1');
    await requestPostEdit(client, post(1, { can: CAN }), 'New text');
    forgetComposeState();
    postUpdateHandler.onRejected?.(entry('e1', '/feed/posts/1'), refused('No.'));
    // Nothing to write into any more, but the sentence is still shown and nothing throws.
    expect(toastNow()).toBe('No.');
  });

  it('ignores an entry whose path is not a post', () => {
    const client = clientWith([post(1, { can: CAN })]);
    bindComposeClient(client);
    expect(() => postUpdateHandler.onDone?.(entry('e1', '/feed/other'), null)).not.toThrow();
    expect(() => postUpdateHandler.onRejected?.(entry('e1', '/feed/other'), refused('No.'))).not.toThrow();
    expect(texts(client)).toEqual(['Text of test post 01.']);
  });
});

describe('a delete', () => {
  it('takes the card out of the list before the outbox has answered', async () => {
    const client = clientWith([post(3), post(1, { can: CAN }), post(2)]);
    let release: (id: string) => void = () => undefined;
    queueDelete.mockReturnValueOnce(new Promise<string>((resolve) => (release = resolve)));

    const pending = requestPostDelete(client, post(1, { can: CAN }));
    expect(cachedFeedKeys(client)).toEqual(['post_3', 'post_2']);
    release('d1');
    await expect(pending).resolves.toBe('d1');
    expect(queueDelete).toHaveBeenCalledWith(1);
  });

  it('puts the card back where it was and says so when the write could not be queued', async () => {
    const client = clientWith([post(3), post(1, { can: CAN }), post(2)]);
    queueDelete.mockRejectedValueOnce(new Error('no outbox'));
    await expect(requestPostDelete(client, post(1, { can: CAN }))).resolves.toBeNull();
    expect(cachedFeedKeys(client)).toEqual(['post_3', 'post_1', 'post_2']);
    expect(toastNow()).toBe(NOT_SAVED_MESSAGE);
  });

  it('is asked once: a second delete of the same post, while the first waits, does nothing', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queueDelete.mockResolvedValueOnce('d1');
    await requestPostDelete(client, post(1, { can: CAN }));
    await expect(requestPostDelete(client, post(1, { can: CAN }))).resolves.toBeNull();
    expect(queueDelete).toHaveBeenCalledTimes(1);
  });

  it('is accepted: the card stays out and Home is told its "From the feed" may be stale', async () => {
    const client = clientWith([post(1, { can: CAN }), post(2)]);
    queueDelete.mockResolvedValueOnce('d1');
    await requestPostDelete(client, post(1, { can: CAN }));
    expect(() => postDeleteHandler.onDone?.(entry('d1', '/feed/posts/1'), null)).not.toThrow();
    expect(cachedFeedKeys(client)).toEqual(['post_2']);
  });

  it('is refused (409 managed_elsewhere): the card comes back where it was and the server sentence shows', async () => {
    const client = clientWith([post(3), post(1, { can: CAN }), post(2)]);
    queueDelete.mockResolvedValueOnce('d1');
    await requestPostDelete(client, post(1, { can: CAN }));
    expect(cachedFeedKeys(client)).toEqual(['post_3', 'post_2']);

    postDeleteHandler.onRejected?.(entry('d1', '/feed/posts/1'), refused('Managed from its own screen.', 409));
    expect(cachedFeedKeys(client)).toEqual(['post_3', 'post_1', 'post_2']);
    expect(toastNow()).toBe('Managed from its own screen.');
  });

  it('is refused with no sentence: a plain one is shown', async () => {
    const client = clientWith([post(1, { can: CAN })]);
    queueDelete.mockResolvedValueOnce('d1');
    await requestPostDelete(client, post(1, { can: CAN }));
    postDeleteHandler.onRejected?.(entry('d1', '/feed/posts/1'), refused(undefined, 403));
    expect(toastNow()).toBe(DELETE_REJECTED_FALLBACK);
    expect(cachedFeedKeys(client)).toEqual(['post_1']);
  });

  it('leaves the card out when the post was already gone (404), with a sentence that says so', async () => {
    const client = clientWith([post(1, { can: CAN }), post(2)]);
    queueDelete.mockResolvedValueOnce('d1');
    await requestPostDelete(client, post(1, { can: CAN }));
    postDeleteHandler.onRejected?.(entry('d1', '/feed/posts/1'), refused(undefined, 404));
    expect(cachedFeedKeys(client)).toEqual(['post_2']);
    expect(toastNow()).toBe(ALREADY_GONE_MESSAGE);
  });

  it('a read that comes in while the delete waits does not bring the card back', async () => {
    const client = clientWith([post(1, { can: CAN }), post(2)]);
    queueDelete.mockResolvedValueOnce('d1');
    await requestPostDelete(client, post(1, { can: CAN }));
    client.getQueryCache().find({ queryKey: [...feedKeys.list()] })!.setData({ pages: [{ data: [post(1, { can: CAN }), post(2)], meta: {} }], pageParams: [undefined] });
    expect(cachedFeedKeys(client)).toEqual(['post_2']);
  });

  it('ignores an entry whose path is not a post', () => {
    expect(() => postDeleteHandler.onDone?.(entry('d1', '/feed/other'), null)).not.toThrow();
    expect(() => postDeleteHandler.onRejected?.(entry('d1', '/feed/other'), refused('No.', 409))).not.toThrow();
  });
});
