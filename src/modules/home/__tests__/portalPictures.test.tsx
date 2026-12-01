/**
 * The post picture and the author's picture of "From the feed" on Home (owner report after build 207). A picture on the portal loads with
 * the person's bearer, with a box of its own size standing in until the headers are read; one on another host (an Instagram picture) is
 * loaded as it is, with no header.
 */
import { act, render, screen } from '@testing-library/react-native';

import { configureHeldToken, configureTestToken, forgetTestToken, portalSource } from '@/lib/api/testing/portalToken';
import { ThemeProvider } from '@/ui';

import { FeedHighlight } from '../components/FeedHighlight';
import type { PostHighlight } from '../types';

const HIDDEN = { includeHiddenElements: true } as const;

function post(overrides: Partial<PostHighlight> = {}): PostHighlight {
  return {
    key: 'post-1',
    post_id: 1,
    author: { name: 'Test Person', avatar_url: null },
    text: 'Test post',
    image_url: null,
    published_at: null,
    route: '/m/feed/1',
    ...overrides,
  };
}

const show = (value: PostHighlight) =>
  render(
    <ThemeProvider scheme="light">
      <FeedHighlight post={value} review={null} />
    </ThemeProvider>,
  );

afterEach(() => forgetTestToken());

describe('the post picture', () => {
  it('loads a path on the portal with the bearer, with a box of its own size until then', async () => {
    const held = configureHeldToken();
    await show(post({ image_url: 'uploads/feed/test-1.jpg' }));
    expect(screen.queryByTestId('post-image', HIDDEN)).toBeNull();
    expect(screen.getByTestId('post-image-pending', HIDDEN)).toBeTruthy();

    await act(async () => held.release());
    expect((await screen.findByTestId('post-image', HIDDEN)).props.source).toEqual(portalSource('uploads/feed/test-1.jpg'));
    expect(screen.queryByTestId('post-image-pending', HIDDEN)).toBeNull();
  });

  it('loads a picture on another host as it is, with no header', async () => {
    configureTestToken();
    await show(post({ image_url: 'https://i.ibb.co/abc123/test-post.jpg' }));
    const image = screen.getByTestId('post-image', HIDDEN);
    expect(image.props.source).toEqual({ uri: 'https://i.ibb.co/abc123/test-post.jpg' });
    expect(image.props.source).not.toHaveProperty('headers');
  });

  it('draws no picture for a post without one', async () => {
    configureTestToken();
    await show(post());
    expect(screen.queryByTestId('post-image', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('post-image-pending', HIDDEN)).toBeNull();
  });
});

describe('the author\'s picture', () => {
  it('loads from the portal with the bearer', async () => {
    configureTestToken();
    await show(post({ author: { name: 'Test Person', avatar_url: 'uploads/avatars/test-1.png' } }));
    expect((await screen.findByTestId('mock-image', HIDDEN)).props.source).toEqual(portalSource('uploads/avatars/test-1.png'));
  });
});
